const { ChannelType, MessageFlags } = require('discord.js');
const { client }      = require('./discord-client');
const { handleButton, handleModalSubmit } = require('./interactions');
const { requestCard, stage1OpsRow, stage1SundaySalesRow, opsNoteRow } = require('./messages');
const { isSundayMode } = require('./sunday-mode');
const { buildThreadTitle, tagsForStatus, syncTitles } = require('./thread-title');
const { getThread, saveThread } = require('../services/supabase');
const { notifyAdmins } = require('./admin-notify');
const { showClaim, catchUpClaims } = require('./claims');
const { inTurn } = require('./utils/helpers');

// FIX: 'ready' renamed to 'clientReady' in discord.js v15 — use the new name to silence the deprecation warning
client.once('clientReady', () => {
  console.log(`✅ Discord bot ready as ${client.user.tag}`);
  syncTitles();
});

client.on('messageCreate', showClaim);
// At startup, and after a lost connection that Discord could not resume (the messages in between never come)
client.on('shardReady', catchUpClaims);

// Raised by the database when a finished request is clicked again (see supabase/migrations).
const isAlreadyFinal = (err) => String(err?.message).includes('ALREADY_FINAL');

client.on('interactionCreate', async (interaction) => {
  try {
    // After a restart, or some hours in the archive, discord.js doesn't know the post: message.channel would be null.
    if (!interaction.channel) await client.channels.fetch(interaction.channelId);
    // await so a failing handler lands in the catch below instead of crashing the process
    if (interaction.isButton())      return await handleButton(interaction);
    if (interaction.isStringSelectMenu()) {
      // A step menu choice carries a button's custom ID (see stepMenu in messages.js).
      interaction.customId = interaction.values[0];
      const { message } = interaction;
      const editedBefore = message.editedTimestamp;
      let closed = false;
      try {
        return await handleButton(interaction);
      } catch (err) {
        closed = isAlreadyFinal(err); // someone else is just closing it and redraws the card
        throw err;
      } finally {
        // A private reply without deferring means "not allowed": that person can't use the menu anyway.
        const refused = interaction.ephemeral && !interaction.deferred;
        if (!refused && !closed) await resetMenu(message, editedBefore);
      }
    }
    if (interaction.isModalSubmit()) return await handleModalSubmit(interaction);
  } catch (err) {
    console.error('Interaction error:', err);
    const content = isAlreadyFinal(err)
      ? '🚫 This request has already been finalised and cannot be changed.'
      : '⚠️ An error occurred. Please try again.';
    // The interaction may already be acknowledged or expired; never let the error reply throw.
    const reply = interaction.deferred || interaction.replied
      ? interaction.editReply({ content, components: [] })
      : interaction.reply({ content, flags: MessageFlags.Ephemeral });
    await reply.catch(() => {});
  } finally {
    syncTitles(); // also after an error: the status may already be saved
  }
});

// Discord keeps the last choice selected, and choosing it again sends nothing. Redraw a menu that is
// still there (popup closed, save failed) so the same choice works again. If the message was edited
// since the choice, leave it: the edit already redrew the menu or replaced it.
async function resetMenu(message, editedBefore) {
  try {
    await inTurn(message.channelId, async () => {
      const fresh = await message.fetch(true);
      if (fresh.editedTimestamp !== editedBefore) return;
      if (fresh.components.length === 0) return;
      if (message.channel.archived) await message.channel.setArchived(false); // Discord refuses edits in an archived post
      await fresh.edit({ components: fresh.components });
    });
  } catch (err) {
    console.error('Menu reset failed:', err.message || err);
  }
}

const DISCORD_API_TIMEOUT_MS = 10_000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Discord API timeout (${ms}ms): ${label}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Serialize concurrent calls for the same submissionId so we never create two
// Discord threads for one submission. Single-process only; the DB UNIQUE
// constraint on submission_id is the cross-process backstop.
const submissionLocks = new Map();

function processSubmission(payload) {
  const { submissionId } = payload;
  const prev = submissionLocks.get(submissionId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => doProcessSubmission(payload));
  submissionLocks.set(submissionId, next);
  next.finally(() => {
    if (submissionLocks.get(submissionId) === next) submissionLocks.delete(submissionId);
  }).catch(() => {}); // the caller handles the error; unhandled here it would crash the process
  return next;
}

async function doProcessSubmission({ submissionId, date, department, name, items, notes }) {
  const forumChannel = await withTimeout(
    client.channels.fetch(process.env.DISCORD_FORUM_CHANNEL_ID),
    DISCORD_API_TIMEOUT_MS,
    'channels.fetch (forum)',
  );

  if (forumChannel.type !== ChannelType.GuildForum) {
    throw new Error('DISCORD_FORUM_CHANNEL_ID must point to a Forum channel.');
  }

  const record     = { submission_id: submissionId, department, submitter_name: name, items, notes, created_at: new Date() };
  // On Sundays, add a Sales-only TRANSFERRED button so Sales can proceed without Ops
  const sundayComponents = isSundayMode(department) ? [stage1SundaySalesRow(submissionId)] : [];
  const components       = [stage1OpsRow(submissionId, department), ...sundayComponents, opsNoteRow(submissionId)];
  const existing   = await getThread(submissionId);

  let threadId, messageId;

  if (!existing) {
    const threadName = buildThreadTitle({ status: 'PENDING', name, department, date, submissionId });

    // Integrity guard: a timed-out `threads.create` may still succeed on Discord's
    // side after we've already bailed. Attach a deferred-cleanup hook so any
    // thread that lands after the timeout is deleted (and admins are notified
    // if even the cleanup fails). Without this, a slow Discord response leaves
    // an orphan forum post with no DB row → no Sheets sync.
    let timedOut = false;
    const createPromise = forumChannel.threads.create({
      name:        threadName,
      message:     requestCard(record, '🔴 PENDING', components),
      appliedTags: tagsForStatus('PENDING'),
    });
    createPromise.then(
      (thread) => {
        if (!timedOut) return;
        console.warn(`🧹 [${submissionId}] threads.create resolved AFTER timeout — cleaning up orphan thread ${thread.id}`);
        thread.delete('Rollback: thread.create timed out').catch(async (delErr) => {
          console.error(`❌ [${submissionId}] Orphan thread delete failed:`, delErr.message || delErr);
          await notifyAdmins(
            `⚠️ Integrity failure for **${submissionId}**: threads.create timed out but Discord later created thread ${thread.id}, and the cleanup delete also failed.\n` +
            `Orphan thread: <#${thread.id}>\nManual cleanup required.\ndelErr: ${delErr.message || delErr}`
          );
        });
      },
      () => { /* create rejected — no cleanup needed */ }
    );

    let thread;
    try {
      thread = await withTimeout(createPromise, DISCORD_API_TIMEOUT_MS, 'threads.create');
    } catch (err) {
      if (err.message?.startsWith('Discord API timeout')) timedOut = true;
      throw err;
    }

    const starterMessage = await withTimeout(
      thread.fetchStarterMessage(),
      DISCORD_API_TIMEOUT_MS,
      'fetchStarterMessage',
    );
    threadId  = thread.id;
    messageId = starterMessage.id;

    // Integrity guard: the `threads` row drives the Supabase → Sheets webhook.
    // If the insert fails, roll the Discord thread back so we never have a
    // forum post without a matching DB row (which would also skip Sheets).
    try {
      await saveThread({ submissionId, threadId, messageId, department, items, submitterName: name, notes, createdAt: record.created_at });
    } catch (saveErr) {
      console.error(`❌ saveThread failed for ${submissionId} — rolling back Discord thread ${threadId}:`, saveErr);
      try {
        await withTimeout(thread.delete('Rollback: Supabase insert failed'), DISCORD_API_TIMEOUT_MS, 'thread.delete (rollback)');
      } catch (delErr) {
        console.error(`❌ Rollback delete failed for thread ${threadId}:`, delErr);
        await notifyAdmins(
          `⚠️ Integrity failure for **${submissionId}**: Supabase insert failed AND Discord rollback failed.\n` +
          `Orphan thread: <#${threadId}>\nManual cleanup required.\nsaveErr: ${saveErr.message || saveErr}\ndelErr: ${delErr.message || delErr}`
        );
      }
      throw saveErr;
    }

    console.log(`📝 Created thread "${threadName}" for ${submissionId}`);

  } else {
    const thread = await withTimeout(
      client.channels.fetch(existing.thread_id),
      DISCORD_API_TIMEOUT_MS,
      'channels.fetch (existing thread)',
    );
    const existingSkus = (existing.items || []).map(i => i.sku);
    const newItems     = items.filter(i => !existingSkus.includes(i.sku));
    const displayItems = newItems.length ? newItems : items;

    const followUp = requestCard({
      ...record,
      items: displayItems,
      notes: `${notes ? notes + ' | ' : ''}Follow-up submission`,
    }, '🔴 PENDING', components);

    const msg = await withTimeout(
      thread.send(followUp),
      DISCORD_API_TIMEOUT_MS,
      'thread.send (follow-up)',
    );
    threadId  = existing.thread_id;
    messageId = msg.id;

    console.log(`💬 Posted follow-up to thread ${threadId} for ${submissionId}`);
  }

  return { threadId, messageId };
}

function login() {
  return client.login(process.env.DISCORD_TOKEN);
}

module.exports = { login, processSubmission };
