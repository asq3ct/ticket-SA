import 'dotenv/config';
import {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  PermissionFlagsBits,
  AttachmentBuilder,
  MessageFlags,
} from 'discord.js';

/* ------------------------------------------------------------------ */
/* Config & validation                                                 */
/* ------------------------------------------------------------------ */

const {
  BOT_TOKEN,
  GUILD_ID,
  PANEL_CHANNEL_ID,
  OWNER_ROLE_ID,
  ADMIN_ROLE_ID,
  STAFF_ROLE_ID,
  TICKET_LOG_CHANNEL_ID,
  TICKET_CATEGORY_ID,
} = process.env;

const REQUIRED = {
  BOT_TOKEN,
  GUILD_ID,
  PANEL_CHANNEL_ID,
  OWNER_ROLE_ID,
  ADMIN_ROLE_ID,
  STAFF_ROLE_ID,
  TICKET_LOG_CHANNEL_ID,
  TICKET_CATEGORY_ID,
};

const missing = Object.entries(REQUIRED)
  .filter(([, v]) => !v)
  .map(([k]) => k);

if (missing.length) {
  console.error(
    `[FATAL] Missing environment variables: ${missing.join(', ')}\n` +
    `Copy .env.example to .env and fill in the values.`,
  );
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const SILVER = 0xc0c0c0;
const WARNING =
  '⚠️ This form will be submitted to **DonutMarkets Core**. ' +
  'Do not share passwords or other sensitive information.';

// customId prefixes
const ID = {
  select: 'ticket_select',
  modal: (type) => `ticket_modal:${type}`, // buy | sell | support
  close: 'ticket_close',
};

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
  ],
  partials: [Partials.Channel, Partials.Message],
});

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

function buildPanel() {
  const logo = client.user.displayAvatarURL({ size: 256 });

  const embed = new EmbedBuilder()
    .setColor(SILVER)
    .setAuthor({ name: 'Tickets', iconURL: logo })
    .setThumbnail(logo)
    .setDescription(
      'Need help? Make a selection below to open a ticket.\n\n' +
      '**Rules**\n' +
      '↳ Do not open troll tickets. This will result in a ban or blacklist.\n' +
      "↳ Be patient if you don't get a respone from us..",
    );

  const menu = new StringSelectMenuBuilder()
    .setCustomId(ID.select)
    .setPlaceholder('Make a selection ⌄')
    .addOptions(
      { label: 'Buy', value: 'buy', description: 'Open a buy ticket', emoji: '🛒' },
      { label: 'Sell', value: 'sell', description: 'Open a sell ticket', emoji: '🏪' },
      { label: 'Support', value: 'support', description: 'Get support from staff', emoji: '👤' },
    );

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

async function deployPanel() {
  const channel = await client.channels.fetch(PANEL_CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    console.error(`[FATAL] PANEL_CHANNEL_ID (${PANEL_CHANNEL_ID}) is not a text channel.`);
    return;
  }

  const payload = buildPanel();

  // Reuse an existing panel message from this bot if present, else post a new one.
  const recent = await channel.messages.fetch({ limit: 25 }).catch(() => null);
  const existing = recent?.find(
    (m) => m.author.id === client.user.id && m.components?.[0]?.components?.[0]?.customId === ID.select,
  );

  if (existing) {
    await existing.edit(payload).catch(() => channel.send(payload));
    console.log('[panel] Updated existing ticket panel.');
  } else {
    await channel.send(payload);
    console.log('[panel] Posted new ticket panel.');
  }
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

function buildModal(type) {
  const isSupport = type === 'support';
  const verb = type === 'buy' ? 'buy' : 'sell';
  const title = isSupport ? 'Support Ticket' : type === 'buy' ? 'Buy Ticket' : 'Sell Ticket';

  const modal = new ModalBuilder().setCustomId(ID.modal(type)).setTitle(title);

  if (isSupport) {
    const q1 = new TextInputBuilder()
      .setCustomId('q1')
      .setLabel('What do you need help with?')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);
    modal.addComponents(new ActionRowBuilder().addComponents(q1));
    return modal;
  }

  const q1 = new TextInputBuilder()
    .setCustomId('q1')
    .setLabel(`Wonna ${verb} Money Or Skelly?`)
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);

  const q2 = new TextInputBuilder()
    .setCustomId('q2')
    .setLabel('How much $ or spawners?')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);

  const q3 = new TextInputBuilder()
    .setCustomId('q3')
    .setLabel('Payment Method?')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);

  modal.addComponents(
    new ActionRowBuilder().addComponents(q1),
    new ActionRowBuilder().addComponents(q2),
    new ActionRowBuilder().addComponents(q3),
  );
  return modal;
}

/* ------------------------------------------------------------------ */
/* Ticket channel creation                                             */
/* ------------------------------------------------------------------ */

function permsFor(type, guild, opener) {
  const base = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: opener.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    },
    {
      id: OWNER_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ],
    },
    {
      id: ADMIN_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageMessages,
      ],
    },
  ];

  if (type === 'support') {
    base.push({
      id: STAFF_ROLE_ID,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
      ],
    });
  }

  return base;
}

async function createTicket(interaction, type) {
  const { guild, user } = interaction;
  const member = interaction.member;

  const safeName = user.username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'user';
  const channel = await guild.channels.create({
    name: `${type}-${safeName}`,
    type: ChannelType.GuildText,
    parent: TICKET_CATEGORY_ID,
    topic: `Ticket opener: ${user.id} | Type: ${type}`,
    permissionOverwrites: permsFor(type, guild, user),
  });

  const title = type === 'buy' ? 'Buy Ticket' : type === 'sell' ? 'Sell Ticket' : 'Support Ticket';
  const box = (value) => `\`\`\`\n${value || '—'}\n\`\`\``;

  const embed = new EmbedBuilder()
    .setColor(SILVER)
    .setTitle(title)
    .setThumbnail(client.user.displayAvatarURL())
    .setDescription(`Welcome <@${user.id}>! Staff will be with you shortly.`);

  if (type === 'support') {
    embed.addFields({
      name: 'What do you need help with?',
      value: box(interaction.fields.getTextInputValue('q1')),
    });
  } else {
    const verb = type === 'buy' ? 'buy' : 'sell';
    embed.addFields(
      {
        name: `Wonna ${verb} Money Or Skelly?`,
        value: box(interaction.fields.getTextInputValue('q1')),
      },
      {
        name: 'How much $ or spawners?',
        value: box(interaction.fields.getTextInputValue('q2')),
      },
      {
        name: 'Payment Method?',
        value: box(interaction.fields.getTextInputValue('q3')),
      },
    );
  }

  const closeBtn = new ButtonBuilder()
    .setCustomId(ID.close)
    .setLabel('Close Ticket')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('🔒');

  await channel.send({
    content: `<@${user.id}>`,
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(closeBtn)],
  });

  return channel;
}

/* ------------------------------------------------------------------ */
/* Transcript & close                                                  */
/* ------------------------------------------------------------------ */

async function buildTranscript(channel) {
  const all = [];
  let lastId;

  // Paginate through the full channel history (oldest -> newest).
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
    if (!batch || batch.size === 0) break;
    all.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }

  all.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const lines = [
    `Transcript for #${channel.name}`,
    `Channel ID: ${channel.id}`,
    `Generated: ${new Date().toISOString()}`,
    `Messages: ${all.length}`,
    '='.repeat(60),
    '',
  ];

  for (const m of all) {
    const ts = new Date(m.createdTimestamp).toISOString();
    let content = m.content || '';
    if (m.embeds.length) {
      const parts = m.embeds
        .map((e) => [e.title, e.description, ...(e.fields || []).map((f) => `${f.name}: ${f.value}`)]
          .filter(Boolean)
          .join(' | '))
        .join(' || ');
      content += (content ? '\n' : '') + `[embed] ${parts}`;
    }
    if (m.attachments.size) {
      content += (content ? '\n' : '') + [...m.attachments.values()].map((a) => `[attachment] ${a.url}`).join('\n');
    }
    lines.push(`[${ts}] ${m.author.tag} (${m.author.id}): ${content || '(no text)'}`);
  }

  return new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), {
    name: `transcript-${channel.name}-${Date.now()}.txt`,
  });
}

async function closeTicket(interaction) {
  const channel = interaction.channel;

  // Only owner/admin/staff may close a ticket.
  const allowedRoles = [OWNER_ROLE_ID, ADMIN_ROLE_ID, STAFF_ROLE_ID];
  const memberRoles = interaction.member?.roles?.cache;
  const isStaff = memberRoles ? allowedRoles.some((id) => memberRoles.has(id)) : false;
  if (!isStaff) {
    return interaction.reply({
      content: '❌ Only staff can close tickets.',
      flags: MessageFlags.Ephemeral,
    });
  }

  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } catch (err) {
    if (err?.code === 10062) {
      console.warn('[close] Stale close interaction (10062) — ignored.');
      return;
    }
    throw err;
  }

  const transcript = await buildTranscript(channel);

  // Identify the opener from the channel topic ("Ticket opener: <id> | ...").
  const openerId = channel.topic?.match(/Ticket opener:\s*(\d+)/)?.[1];
  const opener = openerId ? await client.users.fetch(openerId).catch(() => null) : null;

  // DM the opener (ignore failures — closed DMs).
  if (opener) {
    await opener
      .send({ content: `Your ticket **#${channel.name}** was closed. Transcript attached.`, files: [transcript] })
      .catch(() => console.log(`[close] Could not DM ${opener.tag} (DMs closed).`));
  }

  // Log channel.
  const logChannel = await client.channels.fetch(TICKET_LOG_CHANNEL_ID).catch(() => null);
  if (logChannel?.isTextBased()) {
    const logEmbed = new EmbedBuilder()
      .setColor(SILVER)
      .setTitle('Ticket Closed')
      .addFields(
        { name: 'Channel', value: `#${channel.name}`, inline: true },
        { name: 'Closed by', value: `<@${interaction.user.id}>`, inline: true },
      )
      .setTimestamp();
    await logChannel.send({ embeds: [logEmbed], files: [transcript] }).catch(() => null);
  }

  await interaction.editReply({
    content: 'Transcript generated — this channel will be deleted in 5 seconds.',
  });

  setTimeout(() => channel.delete().catch(() => null), 5000);
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

client.once('clientReady', async () => {
  console.log(`[ready] Logged in as ${client.user.tag}`);
  await deployPanel();
});

client.on('interactionCreate', async (interaction) => {
  try {
    const age = Date.now() - interaction.createdTimestamp;
    console.log(`[interaction] type=${interaction.type} age=${age}ms ping=${client.ws.ping}ms`);

    if (interaction.isStringSelectMenu() && interaction.customId === ID.select) {
      const type = interaction.values[0];
      try {
        await interaction.showModal(buildModal(type));
      } catch (err) {
        if (err?.code === 10062) {
          console.warn('[interaction] Stale select interaction (10062) — ignored.');
        } else {
          console.error('[interaction] showModal failed:', err);
        }
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_modal:')) {
      const type = interaction.customId.split(':')[1];
      try {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      } catch (err) {
        if (err?.code === 10062) {
          console.warn('[interaction] Stale modal submit (10062) — token expired on arrival. Check system clock sync (w32time).');
          return;
        }
        throw err;
      }
      const channel = await createTicket(interaction, type);
      return interaction.editReply({ content: `✅ Your ticket has been created: <#${channel.id}>` });
    }

    if (interaction.isButton() && interaction.customId === ID.close) {
      return closeTicket(interaction);
    }
  } catch (err) {
    console.error('[interaction] Error:', err);
    const msg = { content: '❌ Something went wrong. Please try again or contact staff.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) {
      interaction.followUp(msg).catch(() => null);
    } else if (interaction.isRepliable()) {
      interaction.reply(msg).catch(() => null);
    }
  }
});

// --- Token sanity check (added to catch the most common setup mistake) ---
const _token = (BOT_TOKEN || '').trim();
if (!_token) {
  console.error('[config] BOT_TOKEN is missing from .env. Add it and restart.');
  process.exit(1);
}
if (_token.split('.').length !== 3) {
  console.error(
    '[config] BOT_TOKEN does not look like a bot token.\n' +
    '         A real token has TWO dots, e.g. MTUy....GAbCdE....xxxxx\n' +
    `         The current value ("${_token.slice(0, 6)}...") looks like an Application ID, not a token.\n` +
    '         Fix: Discord Developer Portal > your app > Bot > Reset Token > copy it into .env\n' +
    '         Also enable: Bot > Privileged Gateway Intents > Message Content Intent.'
  );
  process.exit(1);
}
client.on('error', (err) => console.error('[client] error:', err));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));

client.login(_token);