/**
 * Singleton Discord client instance.
 * Extracted into its own file to break the circular dependency between
 * client.js (which registers interaction handlers) and interactions.js
 * (which needs the client to fetch channels).
 *
 * Both files import from here — neither imports from each other for the client.
 */
const { Client, GatewayIntentBits } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ],
});

module.exports = { client };
