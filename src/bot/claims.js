/**
 * PQC's Claim Tasks in the logbook: the "Claimed By" box on the request card, and the paper trail.
 *
 * At every step of a task, PQC's webhook posts a card in the request's post, with the whole current list of who holds
 * units, and what happened. The bot saves both and redraws the card at the top. When the last claim of a request in
 * TECH is undone, the request goes back to PENDING.
 */
const { client } = require('./discord-client');
const { getThreadByPost, getClaimPosts, saveClaim, saveClaimSteps, undoTech } = require('../services/supabase');
const { claimedBox, updateCard, stage1OpsRow, opsNoteRow, isOperations, COLORS } = require('./messages');
const { syncTitles } = require('./thread-title');
const {
  inTurn, drawRequestCard, readRequestCard, cleanThreadButtons, formatDateTime, opsRoleMention,
} = require('./utils/helpers');

const CARD_TITLE = '🙋 Claimed in PQC';
const NOBODY     = /^(⚪ )?Nobody holds a claim now/;

/**
 * PQC's card text as one line, "Alex 10, Sam 4 · QC: Kim 10", or null when nobody holds a claim.
 * The first cards had exactly that line; the newer ones have a line per person: "👤 **Alex** · 10 units".
 */
function readClaimList(text) {
  if (NOBODY.test(text)) return null;
  const people = [...text.matchAll(/^(👤|🔍) \*\*(.+)\*\* · (\d+) units?/gmu)];
  if (people.length === 0) return text;
  const list = (icon) => people.filter(p => p[1] === icon).map(([, , name, count]) => `${name.replaceAll('\\', '')} ${count}`).join(', ');
  const [work, qc] = [list('👤'), list('🔍')];
  return [work, qc && `QC: ${qc}`].filter(Boolean).join(' · ');
}

// A line of the card's "Steps" field: "#812 · Received: **Alex** 3 of 5 units · <t:1798531200:f>"
const STEP       = /^#(\d+) · (Received|Back to Operations|Ready to Return): \*\*(.+)\*\* (\d+(?: of \d+)?) units? · <t:(\d+)(?::\w)?>$/u;
const STEP_TYPES = { 'Received': 'RECEIVED', 'Back to Operations': 'BACK', 'Ready to Return': 'READY' };

/**
 * What happened, for thread_history. `unread` counts the lines the bot can't read: that card is never deleted.
 */
function readSteps(embed) {
  const lines = (embed.fields?.find(f => f.name === 'Steps')?.value ?? '').split('\n').filter(line => line.trim());
  const found = lines.map(line => line.trim().match(STEP)).filter(Boolean);
  return {
    unread: lines.length - found.length,
    steps: found.map(([, number, what, name, count, seconds]) => ({
      number: Number(number), type: STEP_TYPES[what], value: `${name.replaceAll('\\', '')} ${count}`,
      at: new Date(seconds * 1000).toISOString(),
    })),
  };
}

/**
 * Returns the list, the steps and the time on PQC's card, or null for any other message. The webhook's ID decides:
 * anyone can copy the title. DISCORD_PQC_WEBHOOK_ID not set: no message counts as PQC's card.
 */
function readClaimCard(message) {
  if (!message.webhookId || message.webhookId !== process.env.DISCORD_PQC_WEBHOOK_ID) return null;
  const embed = message.embeds[0];
  if (embed?.title !== CARD_TITLE || !embed.description) return null;
  return {
    claimedBy: readClaimList(embed.description),
    claimedAt: message.createdAt.toISOString(),
    ...readSteps(embed),
  };
}

// The last claim was undone after Operations gave the units. A later TECH, or "Units given", wins over that card.
const allUnclaimed = ({ status, department, claimed_by: names, claimed_at: at, units_given_at: given }) =>
  status === 'TECH' && isOperations(department) && at && !names && (!given || new Date(at) > new Date(given));

// A PENDING request always has its first menu on the card at the top.
const lostMenu = ({ status, claimed_by: names, claimed_at: at }, rows) =>
  status === 'PENDING' && at && !names && !JSON.stringify(rows).includes('s1_transferred_');

/**
 * Does in the post what "Change status" does: the first menu on the card at the top, and the TECH card loses its own.
 */
async function showPending(post, starterMsg, record) {
  const { submission_id: submissionId, department } = record;
  const { date, time } = formatDateTime();
  await drawRequestCard(starterMsg, record, `🔙 Back to **PENDING**: everyone unclaimed in PQC — ${date}, ${time}`,
    [stage1OpsRow(submissionId, department), opsNoteRow(submissionId)]);
  await cleanThreadButtons(post);
  await post.send(updateCard({
    color: COLORS.red, title: '🔴 Back to PENDING', ping: opsRoleMention(),
    text: 'nobody holds a claim in PQC now. Choose **TECH** again when you give the units to the next Technician.',
    by: 'PQC',
  }));
  syncTitles();
  console.log(`🔙 [${submissionId}] Back to PENDING: everyone unclaimed`);
}

/**
 * Saves the lists and steps on PQC's cards in this post, redraws the card at the top, and deletes PQC's older cards:
 * each card has the whole list, so the newest says it all. Every list and step is saved first (the database adds each
 * change of the list to thread_history). All in this post's turn, so the latest status, menus and list are kept.
 */
function syncClaims(post) {
  return inTurn(post.id, async () => {
    // shortcut: PQC's cards further back than 100 messages are not seen; page back if a post ever gets that long
    const messages = await post.messages.fetch({ limit: 100 }); // newest first
    const cards    = [...messages.filter(readClaimCard).values()].reverse();
    if (cards.length === 0) return;
    const { submission_id: submissionId } = await getThreadByPost(post.id) ?? {};
    if (!submissionId) return;
    for (const card of cards) {
      const claim = readClaimCard(card);
      await saveClaim(submissionId, claim);
      await saveClaimSteps(submissionId, claim.steps);
      if (claim.unread > 0) console.error(`[${submissionId}] PQC card ${card.id}: ${claim.unread} step(s) not understood`);
    }

    let record = await getThreadByPost(post.id);
    if (allUnclaimed(record) && await undoTech(record)) record = await getThreadByPost(post.id);
    const wasArchived = post.archived;
    const starterMsg  = await post.fetchStarterMessage({ force: true });
    const { status, rows, claimed } = readRequestCard(starterMsg);
    const isBack = lostMenu(record, rows);
    if (isBack) {
      await showPending(post, starterMsg, record);
    } else if (claimed !== claimedBox(record)) {
      await drawRequestCard(starterMsg, record, status, rows);
      console.log(`🙋 [${submissionId}] Claimed by: ${record.claimed_by ?? 'nobody'}`);
    }

    const older = cards.slice(0, -1).filter(card => readClaimCard(card).unread === 0);
    try {
      if (older.length > 0 && post.archived) await post.setArchived(false); // Discord refuses it in an archived post
      for (const card of older) await card.delete();
    } catch (err) { // e.g. the bot may not delete messages here (Manage Messages): the box is right anyway
      console.error(`[${submissionId}] Older PQC cards not deleted:`, err.message || err);
    }
    if (wasArchived && !isBack && !post.archived) await post.setArchived(true);
  });
}

async function showClaim(message) {
  if (!readClaimCard(message)) return;
  try {
    await syncClaims(message.channel);
  } catch (err) {
    console.error(`Claim not shown in post ${message.channelId}:`, err.message || err);
  }
}

/**
 * Cards posted while the bot was offline: looks once at every open request that can be claimed.
 */
async function catchUpClaims() {
  if (!process.env.DISCORD_PQC_WEBHOOK_ID) return;
  try {
    for (const { submission_id: submissionId, thread_id: threadId } of await getClaimPosts()) {
      try {
        await syncClaims(await client.channels.fetch(threadId));
      } catch (err) {
        console.error(`[${submissionId}] Claims not checked:`, err.message || err); // e.g. the post was deleted
      }
    }
  } catch (err) {
    console.error('Claims not checked:', err.message || err);
  }
}

module.exports = { readClaimCard, showClaim, catchUpClaims };
