/**
 * The "Claimed By" box on the request card.
 *
 * When Technicians claim or unclaim units in PQC, PQC's webhook posts a card with the whole current list in
 * the request's post. The bot saves that list on the request's row and redraws the card at the top.
 */
const { client } = require('./discord-client');
const { getThreadByPost, getTechPosts, saveClaim } = require('../services/supabase');
const { claimedBox } = require('./messages');
const { inTurn, drawRequestCard, readRequestCard } = require('./utils/helpers');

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

/**
 * Returns the list and time on PQC's card, or null for any other message. The webhook's ID decides:
 * anyone can copy the title. DISCORD_PQC_WEBHOOK_ID not set: no message counts as PQC's card.
 */
function readClaimCard(message) {
  if (!message.webhookId || message.webhookId !== process.env.DISCORD_PQC_WEBHOOK_ID) return null;
  const embed = message.embeds[0];
  if (embed?.title !== CARD_TITLE || !embed.description) return null;
  return {
    claimedBy: readClaimList(embed.description),
    claimedAt: message.createdAt.toISOString(),
  };
}

/**
 * Saves the lists on PQC's cards in this post, redraws the card at the top, and deletes PQC's older cards: each card
 * has the whole list, so the newest says it all. Every list is saved first, and the database adds each change to
 * thread_history. All in this post's turn, so the latest status, menus and list are kept.
 */
function syncClaims(post) {
  return inTurn(post.id, async () => {
    // shortcut: PQC's cards further back than 100 messages are not seen; page back if a post ever gets that long
    const messages = await post.messages.fetch({ limit: 100 }); // newest first
    const cards    = [...messages.filter(readClaimCard).values()].reverse();
    if (cards.length === 0) return;
    const { submission_id: submissionId } = await getThreadByPost(post.id) ?? {};
    if (!submissionId) return;
    for (const card of cards) await saveClaim(submissionId, readClaimCard(card));

    const record      = await getThreadByPost(post.id);
    const wasArchived = post.archived;
    const starterMsg  = await post.fetchStarterMessage({ force: true });
    const { status, rows, claimed } = readRequestCard(starterMsg);
    if (claimed !== claimedBox(record)) {
      await drawRequestCard(starterMsg, record, status, rows);
      console.log(`🙋 [${submissionId}] Claimed by: ${record.claimed_by ?? 'nobody'}`);
    }

    const older = cards.slice(0, -1);
    try {
      if (older.length > 0 && post.archived) await post.setArchived(false); // Discord refuses it in an archived post
      for (const card of older) await card.delete();
    } catch (err) { // e.g. the bot may not delete messages here (Manage Messages): the box is right anyway
      console.error(`[${submissionId}] Older PQC cards not deleted:`, err.message || err);
    }
    if (wasArchived && !post.archived) await post.setArchived(true);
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
 * Cards posted while the bot was offline: looks once at every request in Tech. PQC posts no cards for others.
 */
async function catchUpClaims() {
  if (!process.env.DISCORD_PQC_WEBHOOK_ID) return;
  try {
    for (const { submission_id: submissionId, thread_id: threadId } of await getTechPosts()) {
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
