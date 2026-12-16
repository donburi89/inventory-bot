const { MessageFlags, ButtonBuilder, ActionRowBuilder, ButtonStyle, escapeMarkdown } = require('discord.js');
const {
  buildStatusEmbed,
  stage2SalesRow,
  stage2OpsRow,
  confirmationRow,
  stage1OpsRow,
  stage1SundaySalesRow,
  opsNoteRow,
  updateCard,
  COLORS,
  STAGE1_CARDS,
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
} = require('../../services/supabase');
const { client } = require('../discord-client');
const { isSundayMode } = require('../sunday-mode');
const { updateThreadTitle } = require('../thread-title');
const { notifyAdmins } = require('../admin-notify');

const {
  formatDateTime,
  parseCustomId,
  hasOpsRole,
  hasSalesRole,
  opsRoleMention,
  salesRoleMention,
  fetchStarterEmbed,
  announceInThread,
  clearControls,
  cleanThreadButtons
} = require('../utils/helpers');

function pickStage2Row(department, submissionId) {
  const dept = String(department || '').trim().toLowerCase();
  return dept === 'sales' ? stage2SalesRow(submissionId) : stage2OpsRow(submissionId);
}

async function handleOpsNote(interaction, id) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can add operations notes.', flags: MessageFlags.Ephemeral });
  }
  const record = await getThread(id);
  return interaction.showModal(opsNoteModal(id, record?.ops_note ?? ''));
}

async function handleStage1Ops(interaction, action, submissionId, embed) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(interaction.member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();
  const ACTION = action.toUpperCase();

  const isTerminal = ACTION === 'CANCELLED';
  const department = embed.fields.find(f => f.name === 'Department')?.value ?? '—';

  const statusLine = `🔄 Status updated to **${ACTION}** by **${userName}** (OPS) — ${date}, ${time}`;
  const updatedEmbed = buildStatusEmbed(embed, statusLine);

  // Save first: if this fails, the buttons stay and the user sees an error.
  await updateThreadStatus(submissionId, ACTION, userName);

  try {
    await interaction.message.edit({ embeds: [updatedEmbed], components: [] });
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
  }

  updateThreadTitle(submissionId, ACTION).catch(e => console.error('Title update failed:', e));

  if (isTerminal) {
    await announceInThread(interaction.message, updateCard({
      color: COLORS.grey, title: '🛑 CANCELLED', text: 'This request is closed.', by: userName,
    }));
  } else {
    const isSalesRequest = String(department || '').trim().toLowerCase() === 'sales';
    await interaction.message.channel.send(updateCard({
      ...STAGE1_CARDS[ACTION],
      ping: isSalesRequest ? salesRoleMention() : opsRoleMention(),
      text: 'choose what happened to the items when ready.',
      by: userName,
      rows: [pickStage2Row(department, submissionId), opsNoteRow(submissionId)],
    }));
  }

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

  const { starterMsg, embed: starterEmbed } = await fetchStarterEmbed(interaction, submissionId);
  if (!starterMsg || !starterEmbed) {
    return interaction.editReply({ content: '⚠️ Could not find the original embed.' });
  }

  const statusLine = `✅ **CONFIRMED: ${ACTION}** — finalised by **${userName}** (OPS) — ${date}, ${time}`;
  const updatedEmbed = buildStatusEmbed(starterEmbed, statusLine);

  await confirmPendingAction(submissionId, ACTION, userName);

  // The request is now final, so a retry would be refused: finish the Discord steps best-effort.
  try {
    await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
    await clearControls(interaction.message);
  } catch (err) {
    console.error('Embed edit failed (request already saved as final):', err.message);
  }

  updateThreadTitle(submissionId, `CONFIRMED:${ACTION}`).catch(e => console.error('Title update failed:', e));

  await announceInThread(interaction.message, updateCard({
    color: COLORS.green, title: `✅ ${ACTION} confirmed`, text: 'This request is closed.', by: userName,
  }));

  await cleanThreadButtons(starterMsg.channel);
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
  return interaction.showModal(stage2ProofModal(submissionId, 'RESOLVED'));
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

  const { starterMsg, embed: starterEmbed } = await fetchStarterEmbed(interaction, submissionId);
  if (!starterMsg || !starterEmbed) {
    return interaction.editReply({ content: '⚠️ Could not find the original embed.' });
  }

  const statusLine = `🔙 Status reverted to **Stage 1** by **${userName}** — ${date}, ${time}`;
  const updatedEmbed = buildStatusEmbed(starterEmbed, statusLine);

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
    await starterMsg.edit({ embeds: [updatedEmbed], components: [stage1OpsRow(submissionId), opsNoteRow(submissionId)] });
    await clearControls(interaction.message);
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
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

  const { starterMsg, embed: starterEmbed } = await fetchStarterEmbed(interaction, submissionId);
  if (!starterMsg || !starterEmbed) {
    return interaction.editReply({ content: '⚠️ Could not find the original embed.' });
  }

  if (action === 'yes') {
    const pending = await getPendingAction(submissionId);
    const confirmedStatus = pending?.pending_action ?? 'CONFIRMED';
    const originalSubmitter = pending?.pending_by ?? 'Sales';

    let splitSummary = '';
    if (confirmedStatus === 'RESOLVED') {
      const record = await getThread(submissionId);
      if (record && record.item_resolutions) {
        const finalResolutions = record.item_resolutions;
        const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
        const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
        splitSummary = ` (${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;
      }
    }

    const statusLine = `✅ **CONFIRMED: ${confirmedStatus}**${splitSummary} — prompted by **${originalSubmitter}**, confirmed by **${userName}** (OPS) — ${date}, ${time}`;
    const updatedEmbed = buildStatusEmbed(starterEmbed, statusLine);

    if (confirmedStatus === 'RESOLVED') {
      await confirmPendingResolution(submissionId, userName);
    } else {
      await confirmPendingAction(submissionId, confirmedStatus, userName);
    }

    // The request is now final, so a retry would be refused: finish the Discord steps best-effort.
    try {
      await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
      await clearControls(interaction.message);
    } catch (err) {
      console.error('Embed edit failed (request already saved as final):', err.message);
    }

    updateThreadTitle(submissionId, `CONFIRMED:${confirmedStatus}`).catch(e => console.error('Title update failed:', e));

    await announceInThread(interaction.message, updateCard({
      color: COLORS.green,
      title: `✅ ${confirmedStatus === 'RESOLVED' ? 'Split' : confirmedStatus} confirmed`,
      text: `Proof sent by **${escapeMarkdown(originalSubmitter)}**. This request is closed.`,
      by: userName,
    }));

    await cleanThreadButtons(starterMsg.channel);
    return interaction.deleteReply();
  }

  if (action === 'no') {
    const statusLine = `❌ Proof **REJECTED** by **${userName}** (OPS) — ${date}, ${time}`;
    const updatedEmbed = buildStatusEmbed(starterEmbed, statusLine);

    await updateThreadStatus(submissionId, 'REJECTED_BY_OPS', userName);

    try {
      await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
      // Clear this one directly: the sweep only reaches the last 15 messages.
      await clearControls(interaction.message).catch(() => {});
      await cleanThreadButtons(starterMsg.channel);

      // A new message, not an edit: edits don't notify Sales.
      await starterMsg.channel.send(updateCard({
        color: COLORS.red, title: '❌ Proof rejected', ping: salesRoleMention(),
        text: 'check the proof and send it again.', by: userName, rows: [stage2SalesRow(submissionId)],
      }));
    } catch (err) {
      console.error('Embed edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
    }

    return interaction.deleteReply();
  }
}

async function handleStage1Sunday(interaction, submissionId, embed) {
  if (!hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use this button.', flags: MessageFlags.Ephemeral });
  }
  const department = embed.fields.find(f => f.name === 'Department')?.value ?? '—';
  if (!isSundayMode(department)) {
    return interaction.reply({ content: '🚫 This button is only available on Sundays.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(sundayProofModal(submissionId, 'TRANSFERRED'));
}

// ─── Main Router ────────────────────────────────────────────────────────────

async function handleButton(interaction) {
  const { customId, message } = interaction;
  const { stage, action, submissionId } = parseCustomId(customId);
  const embed = message.embeds[0];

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
      if (stage === 'confirm' && record.status === 'REJECTED_BY_OPS') {
        try { await clearControls(message); } catch (e) { }
        return interaction.reply({ content: '🚫 This proof was already rejected. Sales needs to send it again.', flags: MessageFlags.Ephemeral });
      }
    }
  }

  // 3. Routing
  if (stage === 's1' && ['transferred', 'tech', 'techtime', 'cancelled'].includes(action)) {
    return handleStage1Ops(interaction, action, submissionId, embed);
  }

  if (stage === 's2ops' && ['sold', 'returned', 'repaired'].includes(action)) {
    return handleStage2Ops(interaction, action, submissionId);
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

  if (stage === 's2' && action === 'changestatus') {
    return handleStage2OpsRevert(interaction, submissionId);
  }

  if (stage === 'confirm') {
    return handleConfirm(interaction, action, submissionId);
  }

  if (stage === 's1sun' && action === 'transferred') {
    return handleStage1Sunday(interaction, submissionId, embed);
  }


  return interaction.reply({ content: '⚠️ Unknown action.', flags: MessageFlags.Ephemeral });
}

module.exports = { handleButton };
