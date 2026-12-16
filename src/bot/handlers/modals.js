const { MessageFlags, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require('discord.js');
const {
  buildStatusEmbed,
  stage2SalesRow,
  confirmationRow,
  opsNoteRow,
  splitTableCard,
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
  setOpsNote,
} = require('../../services/supabase');
const { isSundayMode } = require('../sunday-mode');
const { updateThreadTitle } = require('../thread-title');

const {
  formatDateTime,
  hasOpsRole,
  opsRoleMention,
  salesRoleMention,
  codeBlock,
  fetchStarterEmbed,
  announceInThread,
  cleanThreadButtons
} = require('../utils/helpers');

async function handleSplitModal(interaction, customId, userName, date, time) {
  const parts = customId.split('_');
  const batchIndex = parseInt(parts[2], 10);
  const sourcePrefix = parts[3];
  const submissionId = parts.slice(4).join('_');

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
    const sMatch = rawInput.match(/(\d+)\s*[sS](?:old)?/);
    const rMatch = rawInput.match(/(\d+)\s*[rR](?:eturned)?/);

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

    if (totalParsed !== expectedQty) {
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
      content: `⚠️ **Quantities don't add up for batch ${batchIndex}/${batchTotal}**\n\n${errorLines.join('\n')}\n\nClick below to re-open the form and fix the highlighted items.`,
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

  const targetEmbed = starterMsg ? starterMsg.embeds[0] : null;

  if (!starterMsg || !targetEmbed) {
    return interaction.editReply({ content: `✅ Split saved, but could not locate original thread message.` });
  }

  const statusLine = `✅ **CONFIRMED: RESOLVED** ${splitSummary} — split by **${userName}** (OPS) — ${date}, ${time}`;
  const updatedEmbed = buildStatusEmbed(targetEmbed, statusLine);

  await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
  await setPendingResolution(submissionId, finalResolutions, userName);
  await confirmPendingResolution(submissionId, userName);
  updateThreadTitle(submissionId, `CONFIRMED:RESOLVED`).catch(e => console.error('Title update failed:', e));

  await announceInThread(starterMsg, codeBlock(`🎉 Split resolution finalised by ${userName} (OPS).\nThis request is now closed.`));
  await cleanThreadButtons(threadChannel);

  return interaction.editReply({ content: '✅ Split finalisation complete.' });
}

/**
 * Reads the split popup (splitPickModal). Returns null if the items no longer match the request.
 */
function readPickedSplit(fields, items) {
  const picked = new Set(fields.getStringSelectValues('returned_items').map(Number));
  if (picked.size === 0 || [...picked].some(index => !items[index])) return null;
  const amount = pickedAmount(fields);

  return items.map((item, index) => {
    const qty = Number(item.qty) || 0;
    const returned = !picked.has(index) ? 0 : amount === 'all' ? qty : Math.min(Number(amount), qty);
    return { sku: item.sku, item_name: item.item_name || '', sold: qty - returned, returned };
  });
}

// The amount is only asked when an item has more than one piece.
function pickedAmount(fields) {
  return fields.fields.has('returned_amount') ? fields.getStringSelectValues('returned_amount')[0] : 'all';
}

async function handleSalesProofModal(interaction, customId, userName, date, time) {
  const withoutPrefix = customId.replace('modal_s2_', '');
  const actionEnd = withoutPrefix.indexOf('_');
  const action = withoutPrefix.substring(0, actionEnd);
  const submissionId = withoutPrefix.substring(actionEnd + 1);
  const notes = interaction.fields.getTextInputValue('action_notes') || '';

  const { starterMsg, embed } = await fetchStarterEmbed(interaction, submissionId);
  if (!starterMsg || !embed) {
    return interaction.editReply({ content: '⚠️ Could not find original submission embed.' });
  }

  const threadRecord = await getThread(submissionId);
  if (threadRecord) {
    const isFinalized = threadRecord.status?.startsWith('CONFIRMED') || threadRecord.status === 'CANCELLED';
    if (isFinalized) {
      try { await interaction.message?.edit({ components: [] }); } catch (e) { }
      return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
    }
    // Another person's proof is with Ops: replacing it now could get the wrong numbers confirmed.
    if (threadRecord.status?.endsWith('_PENDING') && threadRecord.pending_by !== userName) {
      return interaction.editReply({ content: `⚠️ **${threadRecord.pending_by}** already sent proof for this request. Please wait for Ops to check it.` });
    }
  }

  const department = embed.fields.find(f => f.name === 'Department')?.value ?? '—';
  const uploadedFiles = interaction.fields.getUploadedFiles('proof_photo');
  const photoUrls = uploadedFiles ? [...uploadedFiles.values()].map(f => f.url) : [];

  if (photoUrls.length === 0) {
    return interaction.editReply({ content: '⚠️ No photos uploaded. Please try again.' });
  }

  let splitSummary = '';
  let finalResolutions = [];
  if (action === 'RESOLVED') {
    const items = (threadRecord?.items ?? []).filter(i => i.sku);
    if (interaction.fields.fields.has('returned_items')) {
      if (pickedAmount(interaction.fields) === 'different') {
        const button = new ButtonBuilder()
          .setCustomId(`continue_split_1_s2_${submissionId}`)
          .setLabel('Enter the amounts')
          .setStyle(ButtonStyle.Primary);
        // The typed form starts with everything sold and can't remember this popup, so repeat the choices.
        const picked = interaction.fields.getStringSelectValues('returned_items')
          .filter(index => items[index]).map(index => `• ${items[index].qty}× ${items[index].sku}`).join('\n');
        return interaction.editReply({
          content: ('Nothing is saved yet. Every item in the next form starts as **sold**, so change the returned ones you picked:\n' +
            `${picked}\n\nThen add your photos again.${notes ? ` Your note, to copy:\n> ${notes}` : ''}`).slice(0, 2000),
          components: [new ActionRowBuilder().addComponents(button)],
        });
      }
      const entries = readPickedSplit(interaction.fields, items);
      if (!entries) {
        return interaction.editReply({ content: '⚠️ The items of this request have changed. Please choose **SPLIT** again.' });
      }
      finalResolutions = entries;
    } else {
      // Typed split (splitResolveModal), saved as a draft before this popup.
      const draft = await getResolutionDraft(submissionId);
      if (draft?.user_id && draft.user_id !== interaction.member.user.id) {
        return interaction.editReply({ content: '⚠️ Someone else is splitting this request. Please choose **SPLIT** again to enter your own numbers.' });
      }
      // The draft is cleared once saved; on a retry, reuse the breakdown already stored. Not after a
      // rejection: those are the numbers Ops refused.
      finalResolutions = draft?.entries ?? (threadRecord?.status === 'RESOLVED_PENDING' ? threadRecord.item_resolutions : null) ?? [];
      if (finalResolutions.length === 0 || finalResolutions.length !== items.length) {
        return interaction.editReply({ content: '⚠️ The split is not complete. Please choose **SPLIT** again and fill in all items.' });
      }
    }
    const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
    const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
    splitSummary = ` (${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;
  }

  const proofContent = [
    codeBlock(`📸 Proof submitted by ${userName} — Action: ${action}${splitSummary} | Department: ${department}`),
    notes ? `> ${notes}` : null,
    photoUrls.join('\n'),
  ].filter(Boolean).join('\n');

  // Discord rejects messages over 2000 chars; refuse before anything is saved.
  if (proofContent.length > 2000) {
    return interaction.editReply({ content: '⚠️ This proof is too long for one Discord message. Please shorten your notes (or upload fewer photos) and submit again.' });
  }

  // Save first: if this fails, nothing is posted and the user sees an error.
  if (action === 'RESOLVED') {
    await setPendingResolution(submissionId, finalResolutions, userName);
  } else {
    await setPendingAction(submissionId, action, userName);
    await updateThreadStatus(submissionId, `${action}_PENDING`, userName);
  }

  if (action === 'RESOLVED') {
    // Already saved, so a failing table must not stop the proof from being posted.
    try {
      await starterMsg.channel.send({
        flags: MessageFlags.IsComponentsV2,
        components: [splitTableCard(finalResolutions, userName, department)],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      console.error('Split table not posted:', err.message);
    }
  }

  // parse: [] — user notes and form fields must never ping @everyone, roles or users.
  const proofMsg = await starterMsg.channel.send({ content: proofContent, allowedMentions: { parse: [] } });
  const statusLine = `📸 **${userName}** prompted **${action}**${splitSummary} from **${department}** — ${date}, ${time}\n[📎 View proof (${photoUrls.length} photo${photoUrls.length > 1 ? 's' : ''})](${proofMsg.url})${notes ? `\n> ${notes}` : ''}\n⏳ Awaiting Ops confirmation`;
  const updatedEmbed = buildStatusEmbed(embed, statusLine);

  try {
    await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
    try { await interaction.message?.edit({ components: [] }); } catch (e) { }
  } catch (err) {
    console.error('Embed edit failed:', err.message);
    return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
  }

  await cleanThreadButtons(starterMsg.channel);

  await starterMsg.channel.send({
    content: codeBlock(`📸 ${userName} has prompted ${action} with proof`) +
      `\n${opsRoleMention()} — please review the proof above and Confirm or Cancel.`,
    components: [confirmationRow(submissionId), opsNoteRow(submissionId)],
    allowedMentions: { parse: ['roles'] },
  });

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

  const { starterMsg, embed } = await fetchStarterEmbed(interaction, submissionId);
  if (!starterMsg || !embed) {
    return interaction.editReply({ content: '⚠️ Could not find original submission embed.' });
  }

  const department = embed.fields.find(f => f.name === 'Department')?.value ?? '—';

  const threadRecord = await getThread(submissionId);
  if (threadRecord) {
    const isFinalized = threadRecord.status?.startsWith('CONFIRMED') || threadRecord.status === 'CANCELLED';
    if (isFinalized) {
      try { await interaction.message?.edit({ components: [] }); } catch (e) { }
      return interaction.editReply({ content: '🚫 This request has already been finalized and cannot be modified.' });
    }
  }

  if (!isSundayMode(department)) {
    return interaction.editReply({ content: '🚫 Sunday mode is only active on Sundays.' });
  }

  const uploadedFiles = interaction.fields.getUploadedFiles('proof_photo');
  const photoUrls = uploadedFiles ? [...uploadedFiles.values()].map(f => f.url) : [];

  if (photoUrls.length === 0) {
    return interaction.editReply({ content: '⚠️ No photos uploaded. Please try again.' });
  }

  let splitSummary = '';
  let splitTable = '';
  if (action === 'RESOLVED') {
    const draft = await getResolutionDraft(submissionId);
    const finalResolutions = draft ? draft.entries : [];
    const totalSold = finalResolutions.reduce((sum, r) => sum + r.sold, 0);
    const totalRet = finalResolutions.reduce((sum, r) => sum + r.returned, 0);
    splitSummary = ` (${totalSold} Sold / ${totalRet} Returned across ${finalResolutions.length} SKU${finalResolutions.length > 1 ? 's' : ''})`;

    if (finalResolutions.length > 0) {
      const tableLines = ['\nSKU                | S  | R  | Name', '-------------------|----|----|------------------------------------'];
      for (const r of finalResolutions) {
          const sku = String(r.sku).padEnd(18).substring(0, 18);
          const sold = String(r.sold).padEnd(2);
          const ret = String(r.returned).padEnd(2);
          const name = String(r.item_name || '').substring(0, 36);
          tableLines.push(`${sku} | ${sold} | ${ret} | ${name}`);
      }
      splitTable = '\n' + tableLines.join('\n');
    }
  }

  const proofContent = [
    codeBlock(`📸 Sunday proof submitted by ${userName} — Action: ${action}${splitSummary} | Department: ${department}${splitTable}`),
    notes ? `> ${notes}` : null,
    photoUrls.join('\n'),
  ].filter(Boolean).join('\n');

  // Discord rejects messages over 2000 chars; refuse before anything is saved.
  if (proofContent.length > 2000) {
    return interaction.editReply({ content: '⚠️ This proof is too long for one Discord message. Please shorten your notes (or upload fewer photos) and submit again.' });
  }

  // Save first: if this fails, nothing is posted and the user sees an error.
  if (action === 'TRANSFERRED') {
    await updateThreadStatus(submissionId, 'TRANSFERRED_SUNDAY', userName);
  }

  // parse: [] — user notes and form fields must never ping @everyone, roles or users.
  const proofMsg = await starterMsg.channel.send({ content: proofContent, allowedMentions: { parse: [] } });

  if (action === 'TRANSFERRED') {
    const statusLine = `🔄 **TRANSFERRED** — prompted by **${userName}** (Sales/Sunday) — ${date}, ${time}\n[📎 View proof (${photoUrls.length} photo${photoUrls.length > 1 ? 's' : ''})](${proofMsg.url})${notes ? `\n> ${notes}` : ''}`;
    const updatedEmbed = buildStatusEmbed(embed, statusLine);

    try {
      await starterMsg.edit({ embeds: [updatedEmbed], components: [] });
    } catch (err) {
      console.error('Embed edit failed:', err.message);
      return interaction.editReply({ content: '⚠️ Could not update the embed. Please try again.' });
    }

    updateThreadTitle(submissionId, 'TRANSFERRED').catch(e => console.error('Title update failed:', e));

    await cleanThreadButtons(starterMsg.channel);

    await starterMsg.channel.send({
      content: codeBlock(
        `🔄 ${userName} (Sales) has marked this as TRANSFERRED with proof — Sunday submission.\n` +
        `Please proceed with SOLD or RETURNED when ready.`
      ) + `\n${salesRoleMention()} — please proceed with the next step when ready.`,
      components: [stage2SalesRow(submissionId), opsNoteRow(submissionId)],
      allowedMentions: { parse: ['roles'] },
    });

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

  await announceInThread(interaction.message, codeBlock(
    `📝 Ops note updated by ${userName} — ${date}, ${time}\n${note}`
  ));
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
