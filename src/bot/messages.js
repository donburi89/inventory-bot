const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags, escapeMarkdown,
} = require('discord.js');
const { columns, textWidth } = require('./columns');

const shorten = (text, max) => text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

// ─── Table cells ──────────────────────────────────────────────────────────────
// Discord has no table component: cells are inline code padded to the same width.

const NBSP = '\u00a0'; // Discord trims normal spaces at the edges of inline code
const cell = (value, width) => `\`${String(value).padEnd(width, NBSP)}\``;
const centerCell = (value, width) =>
  cell(String(value).padStart(Math.ceil((width + String(value).length) / 2), NBSP), width);
const skuWidth = (items) => Math.max(3, ...items.map(i => String(i.sku).length));
const itemName = (item, max) => escapeMarkdown(shorten(String(item.item_name || ''), max));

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

const REQUEST_ITEMS_MAX = 1600; // characters; a card can hold 4000 in total

function requestItems(items, max) {
  const width = skuWidth(items);
  const lines = [`${cell('SKU', width)} ${centerCell('QTY', 5)} **Items (${items.length})**`];
  let used = lines[0].length;
  for (const [index, item] of items.entries()) {
    const row = `${cell(item.sku, width)} ${centerCell(item.qty, 5)} ${itemName(item, 100)}`; // a long name wraps; the longest product name has 79
    if (used + row.length > max) {
      lines.push(`-# … +${items.length - index} more`);
      break;
    }
    lines.push(row);
    used += row.length + 1;
  }
  return lines.join('\n');
}

// Times on the request card are Philippine time.
const manila = (time, options) => new Date(time).toLocaleString('en-US', { timeZone: 'Asia/Manila', ...options });
const clock  = (time) => manila(time, { hour: 'numeric', minute: '2-digit' });

const units = (n) => `${n} unit${n === 1 ? '' : 's'}`;
const CLAIM_LINES_MAX = 10;

/**
 * Who holds the units in PQC (see claims.js), or '' when nobody ever claimed. PQC writes the list as
 * "Alex 10, Sam 4 · QC: Kim 10"; its names never contain a comma or a dot like that.
 */
function claimedBox({ claimed_by: names, claimed_at: at, items }) {
  if (!at) return '';
  const [work, qc] = !names ? [] : names.startsWith('QC: ') ? ['', names.slice(4)] : names.split(' · QC: ');
  const people = [[work, '👤', ''], [qc, '🔍', ' (QC)']].flatMap(([list, icon, role]) =>
    (list ? list.split(', ') : []).map((person) => {
      const [, name, count] = person.match(/^(.+) (\d+)$/) ?? [null, person];
      return { icon, role, name: escapeMarkdown(shorten(name, 40)), count: Number(count) || 0 };
    }));
  const claimed = people.reduce((sum, p) => sum + (p.role ? 0 : p.count), 0);
  const total   = (items ?? []).reduce((sum, i) => sum + (Number(i.qty) || 0), 0);
  const lines   = people.slice(0, CLAIM_LINES_MAX).map(p => `${p.icon} **${p.name}**${p.count ? ` · ${units(p.count)}` : ''}${p.role}`);
  if (people.length === 0) lines.push('⚪ Nobody holds a claim now');
  if (people.length > CLAIM_LINES_MAX) lines.push(`… +${people.length - CLAIM_LINES_MAX} more`);
  return [
    '**🙋 Claimed By**', ...lines,
    `-# ${claimed} of ${units(total)} claimed · ${manila(at, { month: 'numeric', day: 'numeric' })} at ${clock(at)}`,
  ].join('\n');
}

/**
 * The card at the top of a request's post, always drawn from its `threads` row. `status` is the
 * line about the latest step, `rows` the menus and buttons.
 */
function requestCard(record, status, rows = []) {
  const items    = (record.items ?? []).filter(i => i.sku);
  const total    = String(items.reduce((sum, i) => sum + (Number(i.qty) || 0), 0));
  const notes    = (record.notes || '—').trim();
  const created  = new Date(record.created_at);
  const date     = `${manila(created, { year: 'numeric', month: 'short', day: 'numeric' })} at ${clock(created)}`;
  const claimed  = claimedBox(record);
  // A note beside the total has to fit on one line
  const besideTotal = !notes.includes('\n') && textWidth(notes) <= 22000;
  const divider  = () => new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large);

  const container = new ContainerBuilder()
    .setAccentColor(0x5468ff)
    .addTextDisplayComponents(
      textDisplay(`### 📦 Submission #${record.submission_id}`),
      textDisplay(columns(['Department', 'Submitted By', 'Date / Time'], [record.department, record.submitter_name, date], [0, 10700, 21900], escapeMarkdown)),
    )
    .addSeparatorComponents(divider())
    .addTextDisplayComponents(textDisplay(requestItems(items, REQUEST_ITEMS_MAX - claimed.length)))
    .addSeparatorComponents(divider())
    .addTextDisplayComponents(textDisplay(besideTotal
      ? columns(['Total QTY', 'Notes'], [total, notes], [0, 16200], escapeMarkdown)
      : `**Total QTY**\n${total}\n\n**Notes**\n${shorten(escapeMarkdown(notes), 1000)}`))
    .addSeparatorComponents(divider())
    .addTextDisplayComponents(textDisplay(`**Status**\n${shorten(status, 1000)}`));
  if (rows.length > 0) container.addActionRowComponents(...rows);
  container.addTextDisplayComponents(textDisplay(`-# ${record.submission_id} · <t:${Math.floor(created / 1000)}:f>`));

  // A container can't hold a coloured box, so the green box is a container of its own.
  const components = [container];
  if (claimed) components.push(new ContainerBuilder().setAccentColor(COLORS.green).addTextDisplayComponents(textDisplay(claimed)));

  return { flags: MessageFlags.IsComponentsV2, components, allowedMentions: { parse: [] } };
}

/**
 * Split breakdown as a Components V2 card.
 * shortcut: about 45 items fit in Discord's 4000 characters (the largest request so far has 15).
 */
function splitTableCard(resolutions, userName, department, notes) {
  const width = skuWidth(resolutions);
  const row = (sku, sold, returned, name) => `${cell(sku, width)} ${centerCell(sold, 6)} ${centerCell(returned, 6)} ${name}`;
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
      ...resolutions.map(r => row(r.sku, r.sold || '–', r.returned || '–', itemName(r, 40))),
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

const isSales = (department) => String(department || '').trim().toLowerCase() === 'sales';
// Only requests of Operations can be claimed in PQC (see claims.js).
const isOperations = (department) => String(department || '').trim().toLowerCase() === 'operations';
// TrendeNex is a store outside the office: Ops hands the items to a rider, the store confirms receipt.
const isTrendeNex = (department) => String(department || '').trim().toLowerCase() === 'trendenex';

function stage1OpsRow(submissionId, department) {
  if (isTrendeNex(department)) {
    return stepMenu(submissionId, 'Ops: choose a status…', [
      ['s1_transferred', 'TRANSFERRED', '🟡', 'Handed to the rider'],
      ['s1_cancelled',   'CANCELLED',   '🛑', FINAL],
    ]);
  }
  return stepMenu(submissionId, 'Ops: choose a status…', [
    ['s1_transferred', 'TRANSFERRED', '🟡', 'Hand the items over'],
    ...(isSales(department) ? [] : [['s1_tech', 'TECH', '🟣', 'Items go to Tech']]), // Sales items don't go to Tech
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

function stage2TxRow(submissionId) {
  return stepMenu(submissionId, 'TrendeNex: did the items arrive?', [
    ['tx_received', 'RECEIVED', '📦', 'Items arrived, upload proof'],
    ['s2_changestatus', 'Change status', '🔄', 'Ops: go back and choose TRANSFERRED or CANCELLED'],
  ]);
}

/**
 * Stage 2 menu for non-Sales departments (Ops, Tech, Management, Warehouse).
 * Same SOLD/RETURNED/REPAIRED actions but Ops-driven — no proof modal, no confirmation step.
 * Choosing = immediate finalisation. Uses 's2ops_' prefix to distinguish from Sales flow.
 */
function stage2OpsRow(submissionId, stage1Status, department) {
  return stepMenu(submissionId, 'Ops: what happened to the items?', [
    ...(stage1Status === 'TECH' && isOperations(department)
      ? [['s2ops_given', 'Units given', '📦', 'Units that came back went to the next Technician']] : []),
    ...(stage1Status === 'TECH' ? [] : [['s2ops_sold', 'SOLD', '💰', FINAL]]), // items back from Tech can't be sold
    ['s2ops_returned',  'RETURNED',      '↩️', FINAL],
    ['s2ops_repaired',  'REPAIRED',      '🛠️', FINAL],
    ['s2_changestatus', 'Change status', '🔄', 'Go back and choose TRANSFERRED, TECH…'],
  ]);
}

function confirmationRow(submissionId, department) {
  return stepMenu(submissionId, 'Ops: check the proof…', [
    ['confirm_yes', 'Confirm', '✅', FINAL],
    ['confirm_no',  'Cancel',  '❌', `Reject the proof, ${isTrendeNex(department) ? 'TrendeNex' : 'Sales'} sends it again`],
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
  requestCard,
  claimedBox,
  stage1OpsRow,
  stage2SalesRow,
  stage2OpsRow,
  confirmationRow,
  stage1SundaySalesRow,
  opsNoteRow,
  splitTableCard,
  isSales,
  isOperations,
  isTrendeNex,
  stage2TxRow,
  updateCard,
  quote,
  salesNote,
  COLORS,
  STAGE1_CARDS,
};
