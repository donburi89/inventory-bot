const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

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
      { name: 'Status',            value: '🟡  PENDING',                         inline: false }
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

// ─── Button rows ──────────────────────────────────────────────────────────────

function stage1OpsRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`s1_transferred_${submissionId}`).setLabel('TRANSFERRED').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`s1_tech_${submissionId}`).setLabel('TECH').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`s1_techtime_${submissionId}`).setLabel('TECHTIME').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`s1_cancelled_${submissionId}`).setLabel('CANCELLED').setStyle(ButtonStyle.Danger)
  );
}

function stage2SalesRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`s2_sold_${submissionId}`).setLabel('SOLD').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`s2_returned_${submissionId}`).setLabel('RETURNED').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`s2_split_${submissionId}`).setLabel('Split').setStyle(ButtonStyle.Secondary)
  );
}

/**
 * Stage 2 buttons for non-Sales departments (Ops, Tech, Management, Warehouse).
 * Same SOLD/RETURNED/REPAIRED actions but Ops-driven — no proof modal, no confirmation step.
 * Click = immediate finalisation. Uses 's2ops_' prefix to distinguish from Sales flow.
 */
function stage2OpsRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`s2ops_sold_${submissionId}`).setLabel('SOLD').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`s2ops_returned_${submissionId}`).setLabel('RETURNED').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`s2ops_repaired_${submissionId}`).setLabel('REPAIRED').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`s2ops_split_${submissionId}`).setLabel('Split').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`s2_changestatus_${submissionId}`).setLabel('Change Status').setStyle(ButtonStyle.Danger)
  );
}

function confirmationRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`confirm_yes_${submissionId}`).setLabel('✅ Confirm').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`confirm_no_${submissionId}`).setLabel('❌ Cancel').setStyle(ButtonStyle.Danger)
  );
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

/**
 * Stage 2 button row for Sales on Sundays — SOLD and RETURNED only.
 * No REPAIRED, no Change Status. Auto-finalises on click, no Ops confirmation.
 */
function stage2SundaySalesRow(submissionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`s2sun_sold_${submissionId}`)
      .setLabel('SOLD')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`s2sun_returned_${submissionId}`)
      .setLabel('RETURNED')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`s2sun_split_${submissionId}`)
      .setLabel('Split')
      .setStyle(ButtonStyle.Secondary)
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
  stage2SundaySalesRow,
  opsNoteRow,
};
