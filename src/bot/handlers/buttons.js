const { MessageFlags, ButtonBuilder, ActionRowBuilder, ButtonStyle, escapeMarkdown } = require('discord.js');
const {
  stage2SalesRow,
  stage2OpsRow,
  confirmationRow,
  stage1OpsRow,
  stage1SundaySalesRow,
  opsNoteRow,
  updateCard,
  COLORS,
  STAGE1_CARDS,
  isSales,
  isTrendeNex,
  stage2TxRow,
} = require('../messages');
const { stage2ProofModal, sundayProofModal, splitResolveModal, opsNoteModal } = require('../modals');
const {
  updateThreadStatus,
  setPendingAction,
  getPendingAction,
  confirmPendingAction,
  getThread,
  saveResolutionDraft,
  getResolutionDraft,
  clearResolutionDraft,
  setPendingResolution,
  confirmPendingResolution,
  setOpsNote,
  setUnitsGiven,
} = require('../../services/supabase');
const { client } = require('../discord-client');
const { isSundayMode } = require('../sunday-mode');
const { notifyAdmins } = require('../admin-notify');

const {
  formatDateTime,
  parseCustomId,
  hasOpsRole,
  hasSalesRole,
  maySplit,
  opsRoleMention,
  salesRoleMention,
  hasTxRole,
  txRoleMention,
  fetchRequest,
  editRequestCard,
  announceInThread,
  postStepCard,
  STEP_CARD_MOVED,
  clearControls,
  cleanThreadButtons
} = require('../utils/helpers');

function pickStage2Row(department, submissionId, stage1Status) {
  if (isTrendeNex(department)) return stage2TxRow(submissionId);
  return isSales(department) ? stage2SalesRow(submissionId) : stage2OpsRow(submissionId, stage1Status, department);
}

async function handleOpsNote(interaction, id) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can add operations notes.', flags: MessageFlags.Ephemeral });
  }
  const record = await getThread(id);
  return interaction.showModal(opsNoteModal(id, record?.ops_note ?? ''));
}

async function handleStage1Ops(interaction, action, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();
  const ACTION = action.toUpperCase();

  const isTerminal = ACTION === 'CANCELLED';
  const record = await getThread(submissionId);
  if (!record) {
    return interaction.editReply({ content: '⚠️ Could not find this request.' });
  }

  // Older posts still show the old menu.
  if (ACTION === 'TECH' && isSales(record.department)) {
    return interaction.editReply({ content: '🚫 Sales requests can\'t go to TECH. Choose TECHTIME, TRANSFERRED or CANCELLED.' });
  }
  if (isTrendeNex(record.department) && !['TRANSFERRED', 'CANCELLED'].includes(ACTION)) {
    return interaction.editReply({ content: '🚫 TrendeNex requests can only be TRANSFERRED or CANCELLED.' });
  }
  // Without the role nobody could choose RECEIVED, and the request would be stuck at TRANSFERRED.
  if (isTrendeNex(record.department) && ACTION === 'TRANSFERRED' && !process.env.DISCORD_TX_ROLE_ID) {
    return interaction.editReply({ content: '⚠️ The TrendeNex role is not set up in the bot (DISCORD_TX_ROLE_ID), so nobody could confirm receipt. Please tell the admin.' });
  }

  const statusLine = `🔄 Status updated to **${ACTION}** by **${userName}** (OPS) — ${date}, ${time}`;

  // Save first: if this fails, the buttons stay and the user sees an error.
  await updateThreadStatus(submissionId, ACTION, userName);

  try {
    await editRequestCard(interaction.message, record, statusLine);
  } catch (err) {
    console.error('Request card edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the post. Please try again.' });
  }

  let card;
  if (isTerminal) {
    card = await postStepCard(interaction.message, record, statusLine, {
      color: COLORS.grey, title: '🛑 CANCELLED', text: 'This request is closed.', by: userName,
      rows: [opsNoteRow(submissionId)], // Ops often explain afterwards why it was cancelled
    });
  } else {
    card = await postStepCard(interaction.message, record, statusLine, {
      ...STAGE1_CARDS[ACTION],
      ...(isTrendeNex(record.department)
        ? { ping: txRoleMention(), text: 'choose **RECEIVED** with photo proof when the items arrive.' }
        : { ping: isSales(record.department) ? salesRoleMention() : opsRoleMention(), text: 'choose what happened to the items when ready.' }),
      by: userName,
      rows: [pickStage2Row(record.department, submissionId, ACTION), opsNoteRow(submissionId)],
    });
  }

  if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
  return interaction.deleteReply();
}

async function handleStage2Ops(interaction, action, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();
  const ACTION = action.toUpperCase();

  const { starterMsg, record } = await fetchRequest(interaction, submissionId);
  if (!starterMsg) {
    return interaction.editReply({ content: '⚠️ Could not find the original post.' });
  }

  if (isTrendeNex(record.department)) {
    return interaction.editReply({ content: '🚫 TrendeNex requests now close with RECEIVED from TrendeNex. Choose **Change status**, then **TRANSFERRED**, to tag them.' });
  }
  // Older posts still show SOLD after TECH.
  if (ACTION === 'SOLD' && record.status === 'TECH') {
    return interaction.editReply({ content: '🚫 Items back from Tech can\'t be sold. Choose RETURNED or REPAIRED, or Change status.' });
  }

  const statusLine = `✅ **CONFIRMED: ${ACTION}** — finalised by **${userName}** (OPS) — ${date}, ${time}`;

  await confirmPendingAction(submissionId, ACTION, userName);

  // The request is now final, so a retry would be refused: finish the Discord steps best-effort.
  try {
    await editRequestCard(starterMsg, record, statusLine);
    await clearControls(interaction.message);
  } catch (err) {
    console.error('Request card edit failed (request already saved as final):', err.message);
  }

  const card = await postStepCard(starterMsg, record, statusLine, {
    color: COLORS.green, title: `✅ ${ACTION} confirmed`, text: 'This request is closed.', by: userName,
    rows: [opsNoteRow(submissionId)],
  });

  if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
  await cleanThreadButtons(starterMsg.channel, card);
  return interaction.deleteReply();
}

/**
 * TECH already says that the units were given. When some came back and another Technician claims them, the request is
 * still in TECH, so Ops says it here. The step's menu stays: the request is not finished.
 */
async function handleUnitsGiven(interaction, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;

  const record = await getThread(submissionId);
  if (!record?.claimed_by) {
    return interaction.editReply({ content: '🚫 No Technician holds a claim in PQC. Choose this after the next claim, when you hand over the units.' });
  }
  if (!await setUnitsGiven(submissionId, userName)) {
    return interaction.editReply({ content: '🚫 This request is no longer in TECH.' });
  }

  await announceInThread(interaction.message, updateCard({
    color: COLORS.purple, title: '📦 Units given', text: `Claimed in PQC: ${escapeMarkdown(record.claimed_by)}`, by: userName,
  }));

  return interaction.deleteReply();
}

async function handleSplitInitiate(interaction, stage, submissionId) {
  if (stage === 's2' && !hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use Stage 2 buttons.', flags: MessageFlags.Ephemeral });
  }
  if (stage === 's2ops' && !hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  const record = await getThread(submissionId);
  if (!record || !record.items || record.items.length === 0) {
    return interaction.reply({ content: '⚠️ No items found to split.', flags: MessageFlags.Ephemeral });
  }

  const skus = record.items.filter(i => i.sku);
  if (skus.length === 0) return interaction.reply({ content: '⚠️ No valid SKUs found to split.', flags: MessageFlags.Ephemeral });

  const batchIndex = 1;
  const batchTotal = Math.ceil(skus.length / 5);
  const batchSkus = skus.slice(0, 5);

  return interaction.showModal(splitResolveModal(submissionId, batchSkus, batchIndex, batchTotal, stage));
}

async function handleContinueSplit(interaction, customId) {
  const parts = customId.split('_');
  const batchIndex = parseInt(parts[2], 10);
  const sourcePrefix = parts[3];
  const realSubmissionId = parts.slice(4).join('_');
  if (!maySplit(interaction, sourcePrefix)) {
    return interaction.reply({ content: '🚫 You can\'t split this request.', flags: MessageFlags.Ephemeral });
  }

  const record = await getThread(realSubmissionId);
  if (!record || !record.items) {
    return interaction.reply({ content: '⚠️ Submission not found.', flags: MessageFlags.Ephemeral });
  }

  const skus = record.items.filter(i => i.sku);
  const batchTotal = Math.ceil(skus.length / 5);
  const startIndex = (batchIndex - 1) * 5;
  const batchSkus = skus.slice(startIndex, startIndex + 5);

  return interaction.showModal(splitResolveModal(realSubmissionId, batchSkus, batchIndex, batchTotal, sourcePrefix));
}

async function handleSplitProof(interaction, submissionId) {
  if (!maySplit(interaction, 's2')) {
    return interaction.reply({ content: '🚫 Only Sales can use Stage 2 buttons.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(stage2ProofModal(submissionId, 'RESOLVED'));
}

async function handleTxReceived(interaction, submissionId) {
  if (!hasTxRole(interaction)) {
    return interaction.reply({ content: '🚫 Only TrendeNex can confirm that the items arrived.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(stage2ProofModal(submissionId, 'RECEIVED'));
}

async function handleStage2SalesProof(interaction, action, submissionId) {
  if (!hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use Stage 2 buttons.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(stage2ProofModal(submissionId, action.toUpperCase()));
}


async function handleStage2OpsRevert(interaction, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can revert status.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();

  const { starterMsg, record } = await fetchRequest(interaction, submissionId);
  if (!starterMsg) {
    return interaction.editReply({ content: '⚠️ Could not find the original post.' });
  }

  const statusLine = `🔙 Status reverted to **Stage 1** by **${userName}** — ${date}, ${time}`;

  // Save before touching Discord: otherwise Supabase, the Sheet and the dashboard keep the old status.
  try {
    const { status } = await getThread(submissionId);
    if (status.startsWith('CONFIRMED') || status === 'CANCELLED') {
      await clearControls(interaction.message).catch(() => {});
      return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
    }
    await updateThreadStatus(submissionId, 'PENDING', userName);
  } catch (err) {
    console.error('Status revert not saved:', err.message);
    return interaction.editReply({ content: '⚠️ Could not save the change. Please try again.' });
  }

  try {
    await editRequestCard(starterMsg, record, statusLine, [stage1OpsRow(submissionId, record.department), opsNoteRow(submissionId)]);
    await clearControls(interaction.message);
  } catch (err) {
    console.error('Request card edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the post. Please try again.' });
  }

  try { await clearResolutionDraft(submissionId); } catch (e) { }

  await announceInThread(interaction.message, updateCard({
    color: COLORS.red, title: '🔴 Back to PENDING', ping: opsRoleMention(),
    text: 'choose a new status in the request at the top.', by: userName,
  }));

  return interaction.deleteReply();
}

async function handleConfirm(interaction, action, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can confirm actions.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();

  const { starterMsg, record } = await fetchRequest(interaction, submissionId);
  if (!starterMsg) {
    return interaction.editReply({ content: '⚠️ Could not find the original post.' });
  }

  if (action === 'yes') {
    const pending = await getPendingAction(submissionId);
    const confirmedStatus = pending?.pending_action ?? 'CONFIRMED';
    const originalSubmitter = pending?.pending_by ?? 'Sales';

    let splitSummary = '';
    if (confirmedStatus === 'RESOLVED') {
      if (record.item_resolutions) {
        const finalResolutions = record.item_resolutions;
        const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
        const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
        splitSummary = ` (${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;
      }
    }

    const statusLine = `✅ **CONFIRMED: ${confirmedStatus}**${splitSummary} — prompted by **${originalSubmitter}**, confirmed by **${userName}** (OPS) — ${date}, ${time}`;

    if (confirmedStatus === 'RESOLVED') {
      await confirmPendingResolution(submissionId, userName);
    } else {
      await confirmPendingAction(submissionId, confirmedStatus, userName);
    }

    // The request is now final, so a retry would be refused: finish the Discord steps best-effort.
    try {
      await editRequestCard(starterMsg, record, statusLine);
      await clearControls(interaction.message);
    } catch (err) {
      console.error('Request card edit failed (request already saved as final):', err.message);
    }

    const card = await postStepCard(starterMsg, record, statusLine, {
      color: COLORS.green,
      title: `✅ ${confirmedStatus === 'RESOLVED' ? 'Split' : confirmedStatus} confirmed`,
      text: `Proof sent by **${escapeMarkdown(originalSubmitter)}**. This request is closed.`,
      by: userName,
      rows: [opsNoteRow(submissionId)],
    });

    if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
    await cleanThreadButtons(starterMsg.channel, card);
    return interaction.deleteReply();
  }

  if (action === 'no') {
    const statusLine = `❌ Proof **REJECTED** by **${userName}** (OPS) — ${date}, ${time}`;

    await updateThreadStatus(submissionId, 'REJECTED_BY_OPS', userName);

    try {
      await editRequestCard(starterMsg, record, statusLine);
    } catch (err) {
      console.error('Request card edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the post. Please try again.' });
    }

    // A new message, not an edit: edits don't notify the sender.
    const tx = isTrendeNex(record.department);
    const card = await postStepCard(starterMsg, record, statusLine, {
      color: COLORS.red, title: '❌ Proof rejected', ping: tx ? txRoleMention() : salesRoleMention(),
      text: 'check the proof and send it again.', by: userName,
      rows: [tx ? stage2TxRow(submissionId) : stage2SalesRow(submissionId), opsNoteRow(submissionId)],
    });

    // Clear this one directly: the sweep only reaches the last 100 messages.
    await clearControls(interaction.message).catch(() => {});
    if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
    await cleanThreadButtons(starterMsg.channel, card);
    return interaction.deleteReply();
  }
}

async function handleStage1Sunday(interaction, submissionId) {
  if (!hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use this button.', flags: MessageFlags.Ephemeral });
  }
  const record = await getThread(submissionId);
  if (!isSundayMode(record?.department)) {
    return interaction.reply({ content: '🚫 This button is only available on Sundays.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(sundayProofModal(submissionId, 'TRANSFERRED'));
}

// ─── Main Router ────────────────────────────────────────────────────────────

async function handleButton(interaction) {
  const { customId, message } = interaction;
  const { stage, action, submissionId } = parseCustomId(customId);

  // 1. Ops Note (prefix match)
  if (customId.startsWith('opsnote_add_')) {
    return handleOpsNote(interaction, customId.replace('opsnote_add_', ''));
  }

  // 2. Finalized Guard Clause
  if (['s2ops', 'confirm'].includes(stage)) {
    const record = await getThread(submissionId);
    if (record) {
      const isFinalized = record.status?.startsWith('CONFIRMED') || record.status === 'CANCELLED';
      if (isFinalized) {
        try { await clearControls(message); } catch (e) { }
        return interaction.reply({ content: '🚫 This request has already been finalized and cannot be modified.', flags: MessageFlags.Ephemeral });
      }
      // A leftover menu must not confirm a proof that Ops already rejected.
      if (stage === 'confirm' && action === 'yes' && record.status === 'REJECTED_BY_OPS') {
        return interaction.reply({ content: '🚫 This proof was already rejected. The sender needs to send it again. If they have no menu, choose **Cancel** again.', flags: MessageFlags.Ephemeral });
      }
    }
  }

  // 3. Routing
  if (stage === 's1' && ['transferred', 'tech', 'techtime', 'cancelled'].includes(action)) {
    return handleStage1Ops(interaction, action, submissionId);
  }

  if (stage === 's2ops' && ['sold', 'returned', 'repaired'].includes(action)) {
    return handleStage2Ops(interaction, action, submissionId);
  }

  if (stage === 's2ops' && action === 'given') {
    return handleUnitsGiven(interaction, submissionId);
  }

  if (['s2', 's2ops'].includes(stage) && action === 'split') {
    return handleSplitInitiate(interaction, stage, submissionId);
  }

  if (stage === 'continue' && action === 'split') {
    return handleContinueSplit(interaction, customId);
  }

  if (stage === 's2' && action === 'splitproof') {
    return handleSplitProof(interaction, submissionId);
  }

  if (stage === 's2' && ['sold', 'returned'].includes(action)) {
    return handleStage2SalesProof(interaction, action, submissionId);
  }

  if (stage === 'tx' && action === 'received') {
    return handleTxReceived(interaction, submissionId);
  }

  if (stage === 's2' && action === 'changestatus') {
    return handleStage2OpsRevert(interaction, submissionId);
  }

  if (stage === 'confirm') {
    return handleConfirm(interaction, action, submissionId);
  }

  if (stage === 's1sun' && action === 'transferred') {
    return handleStage1Sunday(interaction, submissionId);
  }


  return interaction.reply({ content: '⚠️ Unknown action.', flags: MessageFlags.Ephemeral });
}

module.exports = { handleButton };
