const { MessageFlags, ComponentType, RESTJSONErrorCodes } = require('discord.js');
const { client } = require('../discord-client');
const { getThread } = require('../../services/supabase');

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

/**
 * Fetches the original starter message (the embed post) from a thread.
 */
async function fetchStarterEmbed(interaction, submissionId) {
  try {
    const record = await getThread(submissionId);
    if (!record) return { starterMsg: null, embed: null };
    const guild = await interaction.client.guilds.fetch(process.env.DISCORD_GUILD_ID);
    const threadChannel = await guild.channels.fetch(record.thread_id);
    const starterMsg = await threadChannel.fetchStarterMessage();
    return { starterMsg, embed: starterMsg?.embeds[0] ?? null };
  } catch (e) {
    console.error('fetchStarterEmbed failed:', e.message || e);
    return { starterMsg: null, embed: null };
  }
}

async function announceInThread(message, card) {
  try {
    return await message.channel.send(card);
  } catch (err) {
    console.error('Public announcement failed:', err.message || err);
  }
}

/**
 * Ends a step: deletes its card, so only the current step has a menu. Cards without a menu (proof,
 * split table, notes) stay, and so does the text of messages from before the cards.
 */
async function clearControls(message) {
  if (!message.flags?.has(MessageFlags.IsComponentsV2)) return message.edit({ components: [] });
  const isRow = (c) => c.type === ComponentType.ActionRow;
  if (!message.components.some(c => isRow(c) || c.components?.some(isRow))) return;
  return message.delete().catch(err => {
    if (err.code !== RESTJSONErrorCodes.UnknownMessage) throw err; // already deleted
  });
}

/**
 * Sweeps the thread and ends the steps of past bot messages, except `current`: the new step's card,
 * posted first so there is still a menu if posting it fails.
 */
async function cleanThreadButtons(channel, current) {
  try {
    const msgs = await channel.messages.fetch({ limit: 100 });
    for (const msg of msgs.values()) {
      if (msg.author.bot && msg.components.length > 0 && msg.id !== current?.id) {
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
  fetchStarterEmbed,
  announceInThread,
  clearControls,
  cleanThreadButtons
};
