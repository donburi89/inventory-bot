const { MessageFlags, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require('discord.js');
const {
  stage2SalesRow,
  confirmationRow,
  opsNoteRow,
  splitTableCard,
  updateCard,
  quote,
  salesNote,
  COLORS,
  STAGE1_CARDS,
  isTrendeNex,
} = require('../messages');
const {
  updateThreadStatus,
  setPendingAction,
  getThread,
  saveResolutionDraft,
  getResolutionDraft,
  setPendingResolution,
  confirmPendingResolution,
  confirmPendingAction,
  releaseProof,
  setOpsNote,
} = require('../../services/supabase');
const { isSundayMode } = require('../sunday-mode');

const {
  formatDateTime,
  hasOpsRole,
  maySplit,
  opsRoleMention,
  salesRoleMention,
  fetchRequest,
  editRequestCard,
  announceInThread,
  postStepCard,
  STEP_CARD_MOVED,
  clearControls,
  cleanThreadButtons
} = require('../utils/helpers');

async function handleSplitModal(interaction, customId, userName, date, time) {
  const parts = customId.split('_');
  const batchIndex = parseInt(parts[2], 10);
  const sourcePrefix = parts[3];
  const submissionId = parts.slice(4).join('_');
  if (!maySplit(interaction, sourcePrefix)) {
    return interaction.editReply({ content: '🚫 You can\'t split this request. Nothing was saved.' });
  }

  const record = await getThread(submissionId);
  if (!record || !record.items) {
    return interaction.editReply({ content: '⚠️ Could not find items for this submission.' });
  }

  const allSkus = record.items.filter(i => i.sku);
  const batchTotal = Math.ceil(allSkus.length / 5);
  const startIndex = (batchIndex - 1) * 5;
  const batchSkus = allSkus.slice(startIndex, startIndex + 5);

  const entries = [];
  const previousValues = {};
  const errorSkuIndices = new Set();

  for (let idx = 0; idx < batchSkus.length; idx++) {
    const skuData = batchSkus[idx];
    const rawInput = interaction.fields.getTextInputValue(`sku_${idx}`) || '';
    previousValues[idx] = rawInput;

    let sold = 0, returned = 0;
    // Whole words only: the S of "Same" or the R of "Repair" is not Sold or Returned.
    const sMatch = rawInput.match(/(\d+)\s*s(?:old)?\b/i);
    const rMatch = rawInput.match(/(\d+)\s*r(?:eturned)?\b/i);

    if (sMatch || rMatch) {
      if (sMatch) sold = parseInt(sMatch[1], 10);
      if (rMatch) returned = parseInt(rMatch[1], 10);
    } else {
      const p = rawInput.split(/[\/\s,:-]+/).map(n => parseInt(n, 10)).filter(n => !isNaN(n));
      if (p.length > 0) sold = p[0];
      if (p.length > 1) returned = p[1];
    }

    const totalParsed = sold + returned;
    const expectedQty = Number(skuData.qty) || 0;
    // With words, each number must come right before Sold or Returned, as in the prefilled text:
    // "Sold 3 Returned 0" or "Returned: 3, Sold: 0" would otherwise be read the wrong way round.
    const typed = (rawInput.match(/\d+/g) || []).length;
    const matched = Boolean(sMatch) + Boolean(rMatch);
    const unclear = /[a-z]/i.test(rawInput) ? matched === 0 || typed !== matched : typed > 2;

    if (unclear || totalParsed !== expectedQty) {
      errorSkuIndices.add(idx);
    } else {
      entries.push({ sku: skuData.sku, item_name: skuData.item_name || '', sold, returned });
    }
  }

  if (errorSkuIndices.size > 0) {
    const errorLines = batchSkus.map((skuData, idx) => {
      if (!errorSkuIndices.has(idx)) return null;
      const rawInput = previousValues[idx] || '';
      return `• **${skuData.sku}** (need exactly **${skuData.qty}**) — you entered: \`${rawInput || 'nothing'}\``;
    }).filter(Boolean);

    const retryBtn = new ButtonBuilder()
      .setCustomId(`continue_split_${batchIndex}_${sourcePrefix}_${submissionId}`)
      .setLabel('↩ Fix & Try Again')
      .setStyle(ButtonStyle.Danger);
    const row = new ActionRowBuilder().addComponents(retryBtn);

    return interaction.editReply({
      content: `⚠️ **Some lines don't add up or are unclear (batch ${batchIndex}/${batchTotal})**\n\n${errorLines.join('\n')}\n\nWrite each line like \`2 Sold, 1 Returned\`. Click below to re-open the form and fix these items.`,
      components: [row],
    });
  }

  try {
    await saveResolutionDraft(submissionId, interaction.member.user.id, entries, batchIndex);
  } catch (err) {
    return interaction.editReply({ content: `⚠️ ${err.message}` });
  }

  if (batchIndex < batchTotal) {
    const nextBatchIndex = batchIndex + 1;
    const nextButton = new ButtonBuilder()
      .setCustomId(`continue_split_${nextBatchIndex}_${sourcePrefix}_${submissionId}`)
      .setLabel(`Continue → Batch ${nextBatchIndex}/${batchTotal}`)
      .setStyle(ButtonStyle.Primary);

    const row = new ActionRowBuilder().addComponents(nextButton);

    return interaction.editReply({
      content: `✅ Batch ${batchIndex} saved. Click below to continue.`,
      components: [row]
    });
  }

  const draft = await getResolutionDraft(submissionId);
  if (!draft) return interaction.editReply({ content: '⚠️ Draft lost.' });

  const finalResolutions = draft.entries;
  const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
  const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
  const splitSummary = `(${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;

  if (sourcePrefix === 's2') {
    const proofBtn = new ButtonBuilder()
      .setCustomId(`s2_splitproof_${submissionId}`)
      .setLabel(`Upload Proof to Finish`)
      .setStyle(ButtonStyle.Success);
    const row = new ActionRowBuilder().addComponents(proofBtn);

    return interaction.editReply({
      content: `✅ Split breakdown saved ${splitSummary}. Click below to upload your proof photos and finalize.`,
      components: [row]
    });
  }

  let threadChannel, starterMsg;
  try {
    const guild = await interaction.client.guilds.fetch(process.env.DISCORD_GUILD_ID);
    threadChannel = await guild.channels.fetch(record.thread_id);
    starterMsg = await threadChannel.fetchStarterMessage();
  } catch (e) { }

  if (!starterMsg) {
    return interaction.editReply({ content: `✅ Split saved, but could not locate original thread message.` });
  }

  const statusLine = `✅ **CONFIRMED: RESOLVED** ${splitSummary} — split by **${userName}** (OPS) — ${date}, ${time}`;

  await editRequestCard(starterMsg, record, statusLine);
  await setPendingResolution(submissionId, finalResolutions, userName);
  await confirmPendingResolution(submissionId, userName);

  await announceInThread(starterMsg, updateCard({
    color: COLORS.green, title: '✅ Split confirmed', text: 'This request is closed.', by: userName,
  }));
  await cleanThreadButtons(threadChannel);

  return interaction.editReply({ content: '✅ Split finalisation complete.' });
}

/**
 * Posts the proof card, then the photo links in their own message. Returns that message.
 * The request is already saved here, so a failing card must not stop the photos or lose the note.
 */
async function postProof(channel, buildCard, photoLinks, notes) {
  let content = photoLinks;
  let card;
  try {
    card = await channel.send(buildCard());
  } catch (err) {
    console.error('Proof card not posted:', err.message);
    if (notes) content = `${salesNote(notes).slice(0, 1999 - photoLinks.length)}\n${photoLinks}`;
  }
  try {
    return await channel.send({ content, allowedMentions: { parse: [] } });
  } catch (err) {
    // A card with no photos under it: the resend posts a new one.
    await card?.delete().catch(e => console.error('Empty proof card not deleted:', e.message));
    throw err;
  }
}

async function handleSalesProofModal(interaction, customId, userName, date, time) {
  const withoutPrefix = customId.replace('modal_s2_', '');
  const actionEnd = withoutPrefix.indexOf('_');
  const action = withoutPrefix.substring(0, actionEnd);
  const submissionId = withoutPrefix.substring(actionEnd + 1);
  const notes = interaction.fields.getTextInputValue('action_notes') || '';

  const { starterMsg, record } = await fetchRequest(interaction, submissionId);
  if (!starterMsg) {
    return interaction.editReply({ content: '⚠️ Could not find the original post.' });
  }

  const isFinalized = record.status?.startsWith('CONFIRMED') || record.status === 'CANCELLED';
  if (isFinalized) {
    try { await clearControls(interaction.message); } catch (e) { }
    return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
  }
  // RECEIVED comes only from the TrendeNex menu, SOLD/RETURNED/SPLIT only from the Sales menu.
  if ((action === 'RECEIVED') !== isTrendeNex(record.department)) {
    try { await clearControls(interaction.message); } catch (e) { }
    return interaction.editReply({ content: '🚫 This choice doesn\'t fit this request. Use the menu on the latest card.' });
  }
  // A popup opened before Ops chose Change status must not skip TRANSFERRED.
  if (action === 'RECEIVED' && !['TRANSFERRED', 'REJECTED_BY_OPS', 'RECEIVED_PENDING'].includes(record.status)) {
    return interaction.editReply({ content: '🚫 This request is no longer waiting for TrendeNex. Nothing was saved.' });
  }
  // Another person's proof is with Ops: replacing it now could get the wrong numbers confirmed.
  if (record.status?.endsWith('_PENDING') && record.pending_by && record.pending_by !== userName) {
    return interaction.editReply({ content: `⚠️ **${record.pending_by}** already sent proof for this request. Please wait for Ops to check it. If Ops has no Confirm menu, ask **${record.pending_by}** to send it again.` });
  }

  const { department } = record;
  const uploadedFiles = interaction.fields.getUploadedFiles('proof_photo');
  const photoUrls = uploadedFiles ? [...uploadedFiles.values()].map(f => f.url) : [];

  if (photoUrls.length === 0) {
    return interaction.editReply({ content: '⚠️ No photos uploaded. Please try again.' });
  }

  let splitSummary = '';
  let finalResolutions = [];
  if (action === 'RESOLVED') {
    const items = (record.items ?? []).filter(i => i.sku);
    const draft = await getResolutionDraft(submissionId);
    if (draft?.user_id && draft.user_id !== interaction.member.user.id) {
      return interaction.editReply({ content: '⚠️ Someone else is splitting this request. Please choose **SPLIT** again to enter your own numbers.' });
    }
    // The draft is cleared once saved; on a retry, reuse the breakdown already stored. Not after a
    // rejection: those are the numbers Ops refused.
    finalResolutions = draft?.entries ?? (record.status === 'RESOLVED_PENDING' ? record.item_resolutions : null) ?? [];
    if (finalResolutions.length === 0 || finalResolutions.length !== items.length) {
      return interaction.editReply({ content: '⚠️ The split is not complete. Please choose **SPLIT** again and fill in all items.' });
    }
    const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
    const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
    splitSummary = ` (${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;
  }

  const proofContent = photoUrls.join('\n');

  // Discord rejects messages over 2000 chars; refuse before anything is saved.
  if (proofContent.length > 2000) {
    return interaction.editReply({ content: '⚠️ The photo links are too long for one Discord message. Please upload fewer photos and submit again.' });
  }

  // Save first: if this fails, nothing is posted and the user sees an error.
  if (action === 'RESOLVED') {
    await setPendingResolution(submissionId, finalResolutions, userName);
  } else {
    await setPendingAction(submissionId, action, userName);
    await updateThreadStatus(submissionId, `${action}_PENDING`, userName);
  }

  let card;
  try {
    const proofMsg = await postProof(starterMsg.channel, () => action === 'RESOLVED'
      ? splitTableCard(finalResolutions, userName, department, notes)
      : updateCard({ color: COLORS.orange, title: `📸 ${action} proof`, text: notes && salesNote(notes), by: userName }),
    proofContent, notes);
    const statusLine = `📸 **${userName}** prompted **${action}**${splitSummary} from **${department}** — ${date}, ${time}\n[📎 View proof (${photoUrls.length} photo${photoUrls.length > 1 ? 's' : ''})](${proofMsg.url})\n⏳ Awaiting Ops confirmation${notes ? `\n${quote(notes)}` : ''}`;

    // Before the request card is redrawn: once Ops has this menu, the proof can be checked.
    card = await postStepCard(starterMsg, record, statusLine, {
      color: COLORS.orange, title: '🟠 Waiting for Ops', ping: opsRoleMention(),
      text: 'check the proof above.', by: userName,
      rows: [confirmationRow(submissionId, department), opsNoteRow(submissionId)],
    });
    if (card) { // without a card, its menu is already on the request card
      await editRequestCard(starterMsg, record, statusLine).catch(err => console.error('Request card edit failed:', err.message));
    }
  } catch (err) {
    console.error('Proof did not reach Ops:', err.message || err);
    await releaseProof(submissionId, userName);
    return interaction.editReply({ content: '⚠️ Discord did not accept the proof, so Ops can\'t check it yet. Please send it again. A colleague can also send it.' });
  }
  try { await clearControls(interaction.message); } catch (e) { }
  if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
  await cleanThreadButtons(starterMsg.channel, card);

  return interaction.editReply({
    content: `✅ **${action}** proof submitted with ${photoUrls.length} photo${photoUrls.length > 1 ? 's' : ''}. Ops will review and confirm.`,
  });
}

async function handleSundayProofModal(interaction, customId, userName, date, time) {
  const withoutPrefix = customId.replace('modal_sunday_', '');
  const actionEnd = withoutPrefix.indexOf('_');
  const action = withoutPrefix.substring(0, actionEnd);
  const submissionId = withoutPrefix.substring(actionEnd + 1);
  const notes = interaction.fields.getTextInputValue('sunday_notes') || '';

  const { starterMsg, record } = await fetchRequest(interaction, submissionId);
  if (!starterMsg) {
    return interaction.editReply({ content: '⚠️ Could not find the original post.' });
  }

  const { department } = record;

  const isFinalized = record.status?.startsWith('CONFIRMED') || record.status === 'CANCELLED';
  if (isFinalized) {
    try { await clearControls(interaction.message); } catch (e) { }
    return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
  }

  // A popup left open must not undo a newer step. TRANSFERRED_SUNDAY: sent again after the photos failed.
  if (!['PENDING', 'TRANSFERRED_SUNDAY'].includes(record.status)) {
    return interaction.editReply({ content: '🚫 This request has already moved on. Nothing was saved. Use the menu on the latest card.' });
  }

  if (!isSundayMode(department)) {
    return interaction.editReply({ content: '🚫 Sunday mode is only active on Sundays.' });
  }

  const uploadedFiles = interaction.fields.getUploadedFiles('proof_photo');
  const photoUrls = uploadedFiles ? [...uploadedFiles.values()].map(f => f.url) : [];

  if (photoUrls.length === 0) {
    return interaction.editReply({ content: '⚠️ No photos uploaded. Please try again.' });
  }

  const proofContent = photoUrls.join('\n');

  // Discord rejects messages over 2000 chars; refuse before anything is saved.
  if (proofContent.length > 2000) {
    return interaction.editReply({ content: '⚠️ The photo links are too long for one Discord message. Please upload fewer photos and submit again.' });
  }

  // Save first: if this fails, nothing is posted and the user sees an error.
  if (action === 'TRANSFERRED') {
    await updateThreadStatus(submissionId, 'TRANSFERRED_SUNDAY', userName);
  }

  const proofMsg = await postProof(starterMsg.channel, () => updateCard({
    color: COLORS.yellow, title: `📸 ${action} proof (Sunday)`, text: notes && salesNote(notes), by: userName,
  }), proofContent, notes);

  if (action === 'TRANSFERRED') {
    const statusLine = `🔄 **TRANSFERRED** — prompted by **${userName}** (Sales/Sunday) — ${date}, ${time}\n[📎 View proof (${photoUrls.length} photo${photoUrls.length > 1 ? 's' : ''})](${proofMsg.url})${notes ? `\n${quote(notes)}` : ''}`;

    try {
      await editRequestCard(starterMsg, record, statusLine);
    } catch (err) {
      console.error('Request card edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the post. Please try again.' });
    }

    const card = await postStepCard(starterMsg, record, statusLine, {
      ...STAGE1_CARDS.TRANSFERRED,
      ping: salesRoleMention(),
      text: 'choose what happened to the items when ready.',
      by: userName,
      rows: [stage2SalesRow(submissionId), opsNoteRow(submissionId)],
    });
    if (!card) return interaction.editReply({ content: STEP_CARD_MOVED });
    await cleanThreadButtons(starterMsg.channel, card);

    return interaction.deleteReply();

  } else {
    // Stage 2 Sunday actions (SOLD/RETURNED/RESOLVED) now use the regular Sales flow,
    // so this branch should not be reached. Return an error as a safeguard.
    return interaction.editReply({ content: '⚠️ Unexpected Sunday action. Please use the standard buttons.' });
  }
}

async function handleOpsNoteModal(interaction, customId, userName, date, time) {
  if (!hasOpsRole(interaction)) {
    return interaction.editReply({ content: '🚫 Only Ops/Management can add operations notes.' });
  }
  const submissionId = customId.replace('modal_opsnote_', '');
  const note = interaction.fields.getTextInputValue('note').trim();

  try {
    await setOpsNote(submissionId, note, userName);
  } catch (err) {
    console.error('setOpsNote failed:', err.message);
    return interaction.editReply({ content: '⚠️ Failed to save ops note.' });
  }

  await announceInThread(interaction.message, updateCard({
    color: COLORS.grey, title: '📝 Ops note', text: quote(note), by: userName,
  }));
  return interaction.editReply({ content: '✅ Ops note saved.' });
}

// ─── Main Router ────────────────────────────────────────────────────────────

async function handleModalSubmit(interaction) {
  const { customId, member } = interaction;

  // Defer immediately to prevent interaction timeouts during validation
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const guildMember = await interaction.guild.members.fetch(member.user.id);
  const userName = guildMember.displayName;
  const { date, time } = formatDateTime();

  if (customId.startsWith('modal_split_')) {
    return handleSplitModal(interaction, customId, userName, date, time);
  }
  if (customId.startsWith('modal_s2_')) {
    return handleSalesProofModal(interaction, customId, userName, date, time);
  }
  if (customId.startsWith('modal_sunday_')) {
    return handleSundayProofModal(interaction, customId, userName, date, time);
  }
  if (customId.startsWith('modal_opsnote_')) {
    return handleOpsNoteModal(interaction, customId, userName, date, time);
  }

  return interaction.editReply({ content: '⚠️ Unknown modal submission.' });
}

module.exports = { handleModalSubmit };
