const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags, escapeMarkdown,
} = require('discord.js');

const FIELD_MAX = 1024; // Discord embed field value character limit

/**
 * FIX (Issue 7): Truncate the Items field value if it would exceed Discord's
 * 1024-character field limit. Shows a count of truncated items at the end.
 */
function truncateField(text, max = FIELD_MAX) {
  if (text.length <= max) return text;
  const truncated = text.substring(0, max - 40);
  const lastNewline = truncated.lastIndexOf('\n');
  return truncated.substring(0, lastNewline) + '\n_…(list truncated)_';
}

/**
 * Builds a mobile-friendly items list. Each item spans two lines:
 *   `SKU` × **qty**
 *   Item name (wraps naturally on narrow screens)
 *
 * Items are separated by a blank line. Self-limits to Discord's 1024-char
 * embed-field budget; trailing items are dropped with a "+N more" footer.
 */
function buildItemsList(items) {
  const valid = items.filter(i => i.sku);
  if (valid.length === 0) return '—';

  const BUDGET = FIELD_MAX - 30;
  const blocks = [];
  let used = 0;
  let dropped = 0;

  for (let idx = 0; idx < valid.length; idx++) {
    const i    = valid[idx];
    const sku  = String(i.sku).trim();
    const name = i.item_name || '—';
    const qty  = Number(i.qty) || 0;
    const block = `\`${sku}\` × **${qty}**\n${name}`;
    const sepLen = blocks.length === 0 ? 0 : 2; // blank line between items

    if (used + sepLen + block.length > BUDGET) {
      dropped = valid.length - idx;
      break;
    }
    blocks.push(block);
    used += sepLen + block.length;
  }

  let out = blocks.join('\n\n');
  if (dropped > 0) out += `\n\n_… +${dropped} more_`;
  return out;
}

function buildInitialEmbed({ submissionId, date, time, department, name, items, skus, qty, notes }) {
  let skuDisplay;

  if (items && items.length > 0) {
    skuDisplay = buildItemsList(items);
  } else {
    // Fallback when only SKUs (no item names) are available
    const skuRows = (skus || []).map(s => `\`${String(s).trim()}\``).filter(s => s !== '``');
    skuDisplay = skuRows.length > 0 ? skuRows.join('\n') : '—';
  }

  const totalQty  = items ? items.reduce((s, i) => s + (Number(i.qty) || 0), 0) : qty || 0;
  const itemCount = items ? items.filter(i => i.sku).length : (skus || []).length;

  return new EmbedBuilder()
    .setColor(0x5468ff)
    .setTitle(`📦  Submission  #${submissionId}`)
    .addFields(
      { name: 'Department',        value: department,                           inline: true  },
      { name: 'Submitted By',      value: name,                                 inline: true  },
      { name: 'Date / Time',       value: `${date} at ${time}`,                 inline: true  },
      { name: `Items (${itemCount})`, value: skuDisplay || '—',                inline: false },
      { name: 'Total QTY',         value: String(totalQty),                     inline: true  },
      { name: 'Notes',             value: truncateField(notes || '—'),           inline: true  },
      { name: 'Status',            value: '🔴  PENDING',                         inline: false }
    )
    .setFooter({ text: `ID: ${submissionId}` })
    .setTimestamp();
}

function buildStatusEmbed(originalEmbed, statusLine) {
  const fields    = [...originalEmbed.fields];
  const statusIdx = fields.findIndex(f => f.name === 'Status');
  if (statusIdx !== -1) {
    fields[statusIdx] = { name: 'Status', value: truncateField(statusLine), inline: false };
  }
  return EmbedBuilder.from(originalEmbed).setFields(fields);
}

// ─── Update cards ─────────────────────────────────────────────────────────────
// Every update in a request's thread is a Components V2 card. Unlike in an embed, a tag inside it pings.

const COLORS = {
  yellow: 0xf1c40f, purple: 0x9b59b6, blue: 0x3498db, orange: 0xe67e22,
  red: 0xe74c3c, green: 0x2ecc71, grey: 0x95a5a6,
};

const STAGE1_CARDS = {
  TRANSFERRED: { color: COLORS.yellow, title: '🟡 TRANSFERRED' },
  TECH:        { color: COLORS.purple, title: '🟣 TECH' },
  TECHTIME:    { color: COLORS.blue,   title: '🔵 TECHTIME' },
};

const textDisplay = (content) => new TextDisplayBuilder().setContent(content);
// Escaped, so a note like "2*3 and 1*4" keeps its symbols
const quote = (text) => escapeMarkdown(text).split('\n').map(line => `> ${line}`).join('\n');
// Labelled, so it doesn't read like text from the bot
const salesNote = (text) => `📝 **Note**\n${quote(text)}`;
// Always the last line of a card
const byLine = (name) => textDisplay(`-# ${escapeMarkdown(name)} · <t:${Math.floor(Date.now() / 1000)}:f>`);

/**
 * Message payload for one update. `ping` is a role mention, and the only one the card can notify.
 */
function updateCard({ color, title, text = '', ping = '', by, rows = [] }) {
  const container = new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(textDisplay([`### ${title}`, [ping, text].filter(Boolean).join(' ')].filter(Boolean).join('\n')));
  if (rows.length > 0) container.addActionRowComponents(...rows);
  container.addTextDisplayComponents(byLine(by));

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [], roles: ping ? [ping.replace(/\D/g, '')] : [] },
  };
}

/**
 * Split breakdown as a Components V2 card. Discord has no table component, so the columns are
 * inline code padded to the same width.
 * shortcut: about 45 items fit in Discord's 4000 characters (the largest request so far has 15).
 */
function splitTableCard(resolutions, userName, department, notes) {
  const NBSP = '\u00a0'; // Discord trims normal spaces at the edges of inline code
  const center = (v) => String(v).padStart(Math.ceil((6 + String(v).length) / 2), NBSP).padEnd(6, NBSP);
  const skuWidth = Math.max(3, ...resolutions.map(r => String(r.sku).length));
  const row = (sku, sold, returned, name) =>
    `\`${String(sku).padEnd(skuWidth, NBSP)}\` \`${center(sold)}\` \`${center(returned)}\` ${name}`;
  // Longer names wrap and break the row
  const shortName = (name) => escapeMarkdown(name.length > 40 ? name.slice(0, 39).trimEnd() + '…' : name);
  const total = (key) => resolutions.reduce((sum, r) => sum + r[key], 0);

  const container = new ContainerBuilder()
    .setAccentColor(COLORS.orange)
    .addTextDisplayComponents(textDisplay(
      `### 📸 Split proof\n💰 **${total('sold')} sold** · ↩️ **${total('returned')} returned** · ` +
      `${resolutions.length} SKU${resolutions.length > 1 ? 's' : ''} · ${department}`
    ))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(textDisplay([
      row('SKU', 'SOLD', 'RETURN', '**Item**'),
      ...resolutions.map(r => row(r.sku, r.sold || '–', r.returned || '–', shortName(String(r.item_name || '')))),
    ].join('\n')));
  if (notes) container.addTextDisplayComponents(textDisplay(salesNote(notes)));
  container.addTextDisplayComponents(byLine(userName));

  return { flags: MessageFlags.IsComponentsV2, components: [container], allowedMentions: { parse: [] } };
}

// ─── Step menus and buttons ──────────────────────────────────────────────────

// Each option's value is the custom ID its button used to have, so client.js routes a
// choice exactly like a button press (buttons on older posts still work).
function stepMenu(submissionId, placeholder, options) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`menu_${submissionId}`)
      .setPlaceholder(placeholder)
      .addOptions(options.map(([action, label, emoji, description]) => ({
        value: `${action}_${submissionId}`, label, emoji, description,
      })))
  );
}

const FINAL = "Final, can't be undone";

function stage1OpsRow(submissionId) {
  return stepMenu(submissionId, 'Ops: choose a status…', [
    ['s1_transferred', 'TRANSFERRED', '🟡', 'Hand the items over'],
    ['s1_tech',        'TECH',        '🟣', 'Items go to Tech'],
    ['s1_techtime',    'TECHTIME',    '🔵', 'Items go to TechTime'],
    ['s1_cancelled',   'CANCELLED',   '🛑', FINAL],
  ]);
}

function stage2SalesRow(submissionId) {
  return stepMenu(submissionId, 'Sales: what happened to the items?', [
    ['s2_sold',     'SOLD',     '💰', 'All items sold, upload proof'],
    ['s2_returned', 'RETURNED', '↩️', 'All items returned, upload proof'],
    ['s2_split',    'SPLIT',    '✂️', 'Some sold, some returned'],
  ]);
}

/**
 * Stage 2 menu for non-Sales departments (Ops, Tech, Management, Warehouse).
 * Same SOLD/RETURNED/REPAIRED actions but Ops-driven — no proof modal, no confirmation step.
 * Choosing = immediate finalisation. Uses 's2ops_' prefix to distinguish from Sales flow.
 */
function stage2OpsRow(submissionId) {
  return stepMenu(submissionId, 'Ops: what happened to the items?', [
    ['s2ops_sold',      'SOLD',          '💰', FINAL],
    ['s2ops_returned',  'RETURNED',      '↩️', FINAL],
    ['s2ops_repaired',  'REPAIRED',      '🛠️', FINAL],
    ['s2_changestatus', 'Change status', '🔄', 'Go back and choose TRANSFERRED, TECH…'],
  ]);
}

function confirmationRow(submissionId) {
  return stepMenu(submissionId, 'Ops: check the proof…', [
    ['confirm_yes', 'Confirm', '✅', FINAL],
    ['confirm_no',  'Cancel',  '❌', 'Reject the proof, Sales sends it again'],
  ]);
}

/**
 * Stage 1 button row shown to Sales on Sundays only.
 * Sales can click TRANSFERRED themselves — triggers photo proof modal.
 * No Ops confirmation after — goes straight to Stage 2.
 */
function stage1SundaySalesRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`s1sun_transferred_${submissionId}`)
      .setLabel('TRANSFERRED (Sunday)')
      .setStyle(ButtonStyle.Primary)
  );
}

function opsNoteRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`opsnote_add_${submissionId}`)
      .setLabel('📝 Add Ops Note')
      .setStyle(ButtonStyle.Primary)
  );
}

module.exports = {
  buildInitialEmbed,
  buildStatusEmbed,
  stage1OpsRow,
  stage2SalesRow,
  stage2OpsRow,
  confirmationRow,
  stage1SundaySalesRow,
  opsNoteRow,
  splitTableCard,
  updateCard,
  quote,
  salesNote,
  COLORS,
  STAGE1_CARDS,
};
