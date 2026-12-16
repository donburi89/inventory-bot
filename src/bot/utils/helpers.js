const { MessageFlags } = require('discord.js');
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

function codeBlock(text) {
  return '```\n' + text + '\n```';
}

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

async function announceInThread(message, content) {
  try {
    return await message.channel.send({
      content,
      allowedMentions: { parse: ['roles'] },
    });
  } catch (err) {
    console.error('Public announcement failed:', err.message || err);
  }
}

/**
 * Sweeps the thread and removes buttons from past bot messages.
 */
async function cleanThreadButtons(channel) {
  try {
    const msgs = await channel.messages.fetch({ limit: 15 });
    for (const msg of msgs.values()) {
      // A Components V2 card is all components: clearing them would wipe the split table.
      if (msg.author.bot && msg.components.length > 0 && !msg.flags.has(MessageFlags.IsComponentsV2)) {
        await msg.edit({ components: [] }).catch(() => {});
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
  codeBlock,
  fetchStarterEmbed,
  announceInThread,
  cleanThreadButtons
};
