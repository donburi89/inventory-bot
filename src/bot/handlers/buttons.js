const { MessageFlags, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require('discord.js');
const {
  buildStatusEmbed,
  stage2SalesRow,
  stage2OpsRow,
  confirmationRow,
  stage1OpsRow,
  stage1SundaySalesRow,
  stage2SundaySalesRow,
  opsNoteRow,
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
  codeBlock,
  fetchStarterEmbed,
  announceInThread,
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
  // Show modal immediately with empty prefill to avoid DB query timeout
  return interaction.showModal(opsNoteModal(id, ''));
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

  try {
    await interaction.message.edit({ embeds: [updatedEmbed], components: [] });
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
  }

  await updateThreadStatus(submissionId, ACTION, userName);
  updateThreadTitle(submissionId, ACTION).catch(e => console.error('Title update failed:', e));

  if (isTerminal) {
    await announceInThread(interaction.message, codeBlock(
      `🛑 Status set to CANCELLED by ${userName} (OPS).\n` +
      `This request is now closed — no further action needed.`
    ));
  } else {
    const isSalesRequest = String(department || '').trim().toLowerCase() === 'sales';
    const nextRoleMention = isSalesRequest ? salesRoleMention() : opsRoleMention();
    const nextStepHint = isSalesRequest
      ? 'please proceed with the next step when ready.'
      : 'please finalise the request when ready.';

    await interaction.message.channel.send({
      content: codeBlock(`📢 Status updated to ${ACTION} by ${userName} (OPS)`) +
        `\n${nextRoleMention} — ${nextStepHint}`,
      components: [pickStage2Row(department, submissionId), opsNoteRow(submissionId)],
      allowedMentions: { parse: ['roles'] },
    });
  }

  return interaction.deleteReply();
}

async function handleStage2Ops(interaction, action, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can use these buttons.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const record = await getThread(submissionId);
  if (record?.status?.startsWith('CONFIRMED') || record?.status === 'CANCELLED') {
    try { await interaction.message.edit({ components: [] }); } catch (e) {}
    return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
  }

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

  try {
    await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
    await interaction.message.edit({ components: [] });
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
  }

  await confirmPendingAction(submissionId, ACTION, userName);
  updateThreadTitle(submissionId, `CONFIRMED:${ACTION}`).catch(e => console.error('Title update failed:', e));

  await announceInThread(interaction.message, codeBlock(
    `🎉 ${ACTION} has been finalised by ${userName} (OPS).\n` +
    `This request is now closed.`
  ));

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
  if (stage === 's2sun' && !hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use this button.', flags: MessageFlags.Ephemeral });
  }

  let record;
  try {
    record = await Promise.race([
      getThread(submissionId),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
    ]);
  } catch (e) {
    return interaction.reply({ content: '⚠️ Database is slow right now. Please try again in a moment.', flags: MessageFlags.Ephemeral });
  }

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

  let record;
  try {
    record = await Promise.race([
      getThread(realSubmissionId),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
    ]);
  } catch (e) {
    return interaction.reply({ content: '⚠️ Database is slow right now. Please try again in a moment.', flags: MessageFlags.Ephemeral });
  }

  if (!record || !record.items) {
    return interaction.reply({ content: '⚠️ Submission not found.', flags: MessageFlags.Ephemeral });
  }

  const skus = record.items.filter(i => i.sku);
  const batchTotal = Math.ceil(skus.length / 5);
  const startIndex = (batchIndex - 1) * 5;
  const batchSkus = skus.slice(startIndex, startIndex + 5);

  return interaction.showModal(splitResolveModal(realSubmissionId, batchSkus, batchIndex, batchTotal, sourcePrefix));
}

async function handleSplitProof(interaction, stage, submissionId) {
  if (stage === 's2') {
    return interaction.showModal(stage2ProofModal(submissionId, 'RESOLVED'));
  } else {
    return interaction.showModal(sundayProofModal(submissionId, 'RESOLVED'));
  }
}

async function handleStage2SalesProof(interaction, action, submissionId) {
  if (!hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use Stage 2 buttons.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(stage2ProofModal(submissionId, action.toUpperCase()));
}

async function handleStage2SundaySalesProof(interaction, action, submissionId) {
  if (!hasSalesRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Sales can use Stage 2 buttons.', flags: MessageFlags.Ephemeral });
  }
  return interaction.showModal(sundayProofModal(submissionId, action.toUpperCase()));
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

  try {
    await starterMsg.edit({ embeds: [updatedEmbed], components: [stage1OpsRow(submissionId), opsNoteRow(submissionId)] });
    await interaction.message.edit({ components: [] });
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
  }

  try { await clearResolutionDraft(submissionId); } catch (e) { }

  await announceInThread(interaction.message,
    codeBlock(`🔙 Status reverted to Stage 1 by ${userName} (OPS)`) +
    `\n${opsRoleMention()} — please review the situation and select an action.`
  );

  return interaction.deleteReply();
}

async function handleConfirm(interaction, action, submissionId) {
  if (!hasOpsRole(interaction)) {
    return interaction.reply({ content: '🚫 Only Ops/Management can confirm actions.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const record = await getThread(submissionId);
  if (record?.status?.startsWith('CONFIRMED') || record?.status === 'CANCELLED') {
    try { await interaction.message.edit({ components: [] }); } catch (e) {}
    return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
  }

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

    try {
      await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
      await interaction.message.edit({ components: [] });
    } catch (err) {
      console.error('Embed edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
    }

    if (confirmedStatus === 'RESOLVED') {
      await confirmPendingResolution(submissionId, userName);
    } else {
      await confirmPendingAction(submissionId, confirmedStatus, userName);
    }

    updateThreadTitle(submissionId, `CONFIRMED:${confirmedStatus}`).catch(e => console.error('Title update failed:', e));

    await announceInThread(interaction.message, codeBlock(
      `🎉 ${confirmedStatus} has been CONFIRMED by ${userName} (OPS).\n` +
      `Originally prompted by ${originalSubmitter}. This request is now finalised.`
    ));

    await cleanThreadButtons(starterMsg.channel);
    return interaction.deleteReply();
  }

  if (action === 'no') {
    const statusLine = `❌ Proof **REJECTED** by **${userName}** (OPS) — ${date}, ${time}`;
    const updatedEmbed = buildStatusEmbed(starterEmbed, statusLine);

    try {
      await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
      await cleanThreadButtons(starterMsg.channel);

      await interaction.message.edit({
        content: codeBlock(`❌ Proof rejected by ${userName} (OPS)`) +
          `\n${salesRoleMention()} — please review the rejection and re-submit.`,
        components: [stage2SalesRow(submissionId)],
      });
    } catch (err) {
      console.error('Embed edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
    }

    await updateThreadStatus(submissionId, 'REJECTED_BY_OPS', userName);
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

  // 3. Routing
  if (stage === 's1' && ['transferred', 'tech', 'techtime', 'cancelled'].includes(action)) {
    return handleStage1Ops(interaction, action, submissionId, embed);
  }

  if (stage === 's2ops' && ['sold', 'returned', 'repaired'].includes(action)) {
    return handleStage2Ops(interaction, action, submissionId);
  }

  if (['s2', 's2ops', 's2sun'].includes(stage) && action === 'split') {
    return handleSplitInitiate(interaction, stage, submissionId);
  }

  if (stage === 'continue' && action === 'split') {
    return handleContinueSplit(interaction, customId);
  }

  if (['s2', 's2sun'].includes(stage) && action === 'splitproof') {
    return handleSplitProof(interaction, stage, submissionId);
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

  if (stage === 's2sun' && ['sold', 'returned'].includes(action)) {
    return handleStage2SundaySalesProof(interaction, action, submissionId);
  }

  return interaction.reply({ content: '⚠️ Unknown action.', flags: MessageFlags.Ephemeral });
}

module.exports = { handleButton };
