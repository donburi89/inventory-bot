/**
 * Sends private DMs to one or more admin users when something goes wrong.
 * Configure recipients via the DISCORD_ADMIN_USER_IDS env var (comma-separated
 * Discord user IDs). If unset, notifications are silently skipped.
 *
 * Each admin must share at least one server with the bot AND have DMs from
 * server members enabled, otherwise Discord rejects the DM with a 403.
 */
const { client } = require('./discord-client');

function getAdminIds() {
  const raw = process.env.DISCORD_ADMIN_USER_IDS || '';
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * Send a DM to every configured admin. Best-effort: failures are logged but
 * never thrown, so a misconfigured admin ID can't break the calling flow.
 */
async function notifyAdmins(content) {
  const ids = getAdminIds();
  if (ids.length === 0) {
    console.warn('Sheets sync failure occurred but DISCORD_ADMIN_USER_IDS is not set — no DM sent.');
    return;
  }
  await Promise.allSettled(ids.map(async (id) => {
    try {
      const user = await client.users.fetch(id);
      await user.send({ content });
    } catch (err) {
      console.error(`Failed to DM admin ${id}:`, err.message || err);
    }
  }));
}

module.exports = { notifyAdmins };
