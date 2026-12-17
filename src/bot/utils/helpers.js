const { MessageFlags, ComponentType } = require('discord.js');
const { client } = require('../discord-client');
const { getThread } = require('../../services/supabase');
const { requestCard, updateCard } = require('../messages');

function formatDateTime() {
  const now = new Date();
  return {
    date: now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' }),
    time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' }),
  };
}

function parseCustomId(customId) {
  const parts = customId.split('_');
  const stage = parts[0];
  const action = parts[1];
  const submissionId = parts.slice(2).join('_');
  return { stage, action, submissionId };
}

function hasOpsRole(interaction) {
  return (
    interaction.member.roles.cache.has(process.env.DISCORD_OPS_ROLE_ID) ||
    interaction.member.roles.cache.has(process.env.DISCORD_MANAGEMENT_ROLE_ID)
  );
}

function hasSalesRole(interaction) {
  return interaction.member.roles.cache.has(process.env.DISCORD_SALES_ROLE_ID);
}

const opsRoleMention = () => `<@&${process.env.DISCORD_OPS_ROLE_ID}>`;
const salesRoleMention = () => `<@&${process.env.DISCORD_SALES_ROLE_ID}>`;
const hasTxRole = (interaction) => interaction.member.roles.cache.has(process.env.DISCORD_TX_ROLE_ID);
const txRoleMention = () => `<@&${process.env.DISCORD_TX_ROLE_ID}>`;

/**
 * Fetches a request's row and the card at the top of its post.
 */
async function fetchRequest(interaction, submissionId) {
  try {
    const record = await getThread(submissionId);
    if (!record) return { starterMsg: null, record: null };
    const guild = await interaction.client.guilds.fetch(process.env.DISCORD_GUILD_ID);
    const threadChannel = await guild.channels.fetch(record.thread_id);
    return { starterMsg: await threadChannel.fetchStarterMessage(), record };
  } catch (e) {
    console.error('fetchRequest failed:', e.message || e);
    return { starterMsg: null, record: null };
  }
}

/**
 * Redraws the card at the top of the post. Posts from before the cards have an embed there:
 * clearing content and embeds turns it into a card.
 */
async function editRequestCard(starterMsg, record, status, rows) {
  if (starterMsg.channel.archived) await starterMsg.channel.setArchived(false); // Discord refuses edits in an archived post
  return starterMsg.edit({ content: null, embeds: [], ...requestCard(record, status, rows) });
}

async function announceInThread(message, card) {
  try {
    return await message.channel.send(card);
  } catch (err) {
    console.error('Public announcement failed:', err.message || err);
  }
}

/**
 * Posts the next step's card. If Discord refuses it, the card's dropdown and buttons go on the request at
 * the top instead, so a request is never left with no way forward. Returns the posted card, or null:
 * then nobody was tagged, so the caller tells the person who acted (STEP_CARD_MOVED). If the request
 * can't be edited either, the error is thrown and the person sees it.
 */
async function postStepCard(starterMsg, record, status, card) {
  try {
    return await starterMsg.channel.send(updateCard(card));
  } catch (err) {
    console.error('Step card failed, its controls go on the request instead:', err.message || err);
    await editRequestCard(starterMsg, record, status, card.rows);
    return null;
  }
}
const STEP_CARD_MOVED = '⚠️ Saved, but Discord refused the new card, so its menu and buttons are on the request at the top. Nobody was tagged: please let the next person know.';

/**
 * Ends a step: removes the menu and buttons from its message. The text stays, so the post shows who
 * did what and when.
 */
async function clearControls(message) {
  if (message.id === message.channelId) return; // the request itself: editRequestCard redraws it
  if (!message.flags?.has(MessageFlags.IsComponentsV2)) return message.edit({ components: [] });
  const card = message.components[0].toJSON();
  const components = card.components.filter(c => c.type !== ComponentType.ActionRow);
  if (components.length === card.components.length) return;
  return message.edit({ components: [{ ...card, components }] });
}

/**
 * Sweeps the thread and ends the steps of bot messages older than `current`: the new step's card,
 * posted first so there is still a menu if posting it fails. Newer cards stay: when two people act
 * at the same moment, each sweep would otherwise clear the other's card and leave no menu.
 */
async function cleanThreadButtons(channel, current) {
  try {
    const msgs = await channel.messages.fetch({ limit: 100 });
    for (const msg of msgs.values()) {
      if (msg.author.bot && msg.components.length > 0 && (!current || BigInt(msg.id) < BigInt(current.id))) {
        await clearControls(msg).catch(() => {});
      }
    }
  } catch (e) {
    console.error('cleanThreadButtons failed:', e.message);
  }
}

module.exports = {
  formatDateTime,
  parseCustomId,
  hasOpsRole,
  hasSalesRole,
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
};
