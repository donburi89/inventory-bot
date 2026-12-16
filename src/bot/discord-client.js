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
  rest: {
    // Discord allows 2 renames per post every 10 minutes. Fail right away instead of waiting in
    // memory: thread-title.js tries again later.
    rejectOnRateLimit: ({ method, route, retryAfter }) =>
      method.toUpperCase() === 'PATCH' && route === '/channels/:id' && retryAfter > 30_000,
  },
});

module.exports = { client };
