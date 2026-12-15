/**
 * One-time script: Sync Discord user IDs → employees table.
 *
 * Usage:
 *   node -r dotenv/config scripts/sync-discord-ids.js                                 (uses .env)
 *   node -r dotenv/config scripts/sync-discord-ids.js dotenv_config_path=.env.beta
 *
 * What it does:
 *   1. Logs into Discord and fetches all server members
 *   2. Fetches all employees from Supabase
 *   3. Auto-matches display names → employee names (case-insensitive)
 *   4. Prints a report of matches and mismatches
 *   5. Writes matched IDs to the database (with confirmation prompt)
 */

// Env vars come from the -r dotenv/config preload (see Usage): loading .env here
// would fill any key missing from .env.beta with its production value.

const { Client, GatewayIntentBits } = require('discord.js');
const { createClient } = require('@supabase/supabase-js');
const readline = require('readline');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, answer => { rl.close(); resolve(answer); }));
}

async function main() {
  console.log('🔑 Logging into Discord...');
  await client.login(process.env.DISCORD_TOKEN);

  console.log(`✅ Logged in as ${client.user.tag}`);
  console.log(`📡 Fetching members from guild ${process.env.DISCORD_GUILD_ID}...\n`);

  const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
  const members = await guild.members.fetch();

  console.log(`   Found ${members.size} Discord members\n`);

  // Fetch employees
  const { data: employees, error } = await supabase
    .from('employees')
    .select('id, name, department, discord_id')
    .order('department')
    .order('name');

  if (error) {
    console.error('❌ Failed to fetch employees:', error.message);
    process.exit(1);
  }

  console.log(`   Found ${employees.length} employees in database\n`);
  console.log('═'.repeat(70));
  console.log('  MATCHING REPORT');
  console.log('═'.repeat(70));

  const matched = [];
  const unmatched = [];

  for (const emp of employees) {
    const match = members.find(m =>
      m.displayName.toLowerCase().trim() === emp.name.toLowerCase().trim()
    );

    if (match) {
      const alreadySynced = emp.discord_id === match.user.id;
      matched.push({ emp, discordId: match.user.id, tag: match.user.tag, alreadySynced });
      const status = alreadySynced ? '(already synced)' : '← NEW';
      console.log(`  ✅ ${emp.department.padEnd(12)} | ${emp.name.padEnd(18)} → ${match.user.tag} (${match.user.id}) ${status}`);
    } else {
      unmatched.push(emp);
      console.log(`  ❌ ${emp.department.padEnd(12)} | ${emp.name.padEnd(18)} → NO MATCH FOUND`);
    }
  }

  console.log('═'.repeat(70));

  // Show unmatched Discord members (people in server not in employees table)
  const matchedIds = new Set(matched.map(m => m.discordId));
  const unmatchedMembers = members.filter(m => !m.user.bot && !matchedIds.has(m.user.id));
  if (unmatchedMembers.size > 0) {
    console.log('\n  Discord members NOT matched to any employee:');
    unmatchedMembers.forEach(m => {
      console.log(`    👤 ${m.displayName} (${m.user.tag}) — ID: ${m.user.id}`);
    });
    console.log('');
  }

  // Filter to only new matches
  const toUpdate = matched.filter(m => !m.alreadySynced);

  if (toUpdate.length === 0) {
    console.log('\n✅ All employees are already synced. Nothing to do.\n');
    if (unmatched.length > 0) {
      console.log(`⚠️  ${unmatched.length} employee(s) had no match. You can manually set their discord_id:`);
      for (const emp of unmatched) {
        console.log(`   UPDATE employees SET discord_id = '<DISCORD_USER_ID>' WHERE name = '${emp.name}';`);
      }
      console.log('');
    }
    client.destroy();
    process.exit(0);
  }

  console.log(`\n📝 ${toUpdate.length} employee(s) to update:\n`);
  for (const { emp, discordId, tag } of toUpdate) {
    console.log(`   ${emp.name} → ${tag} (${discordId})`);
  }

  const answer = await ask('\nProceed with writing to database? (y/n): ');
  if (answer.toLowerCase() !== 'y') {
    console.log('❌ Cancelled.');
    client.destroy();
    process.exit(0);
  }

  // Write to database
  let successCount = 0;
  for (const { emp, discordId } of toUpdate) {
    const { error } = await supabase
      .from('employees')
      .update({ discord_id: discordId })
      .eq('id', emp.id);

    if (error) {
      console.error(`   ❌ Failed to update ${emp.name}: ${error.message}`);
    } else {
      console.log(`   ✅ Updated ${emp.name}`);
      successCount++;
    }
  }

  console.log(`\n🎉 Done! ${successCount}/${toUpdate.length} employees updated.`);

  if (unmatched.length > 0) {
    console.log(`\n⚠️  ${unmatched.length} employee(s) had no match. Manually set with:`);
    for (const emp of unmatched) {
      console.log(`   UPDATE employees SET discord_id = '<DISCORD_USER_ID>' WHERE name = '${emp.name}';`);
    }
  }

  client.destroy();
  process.exit(0);
}

main().catch(err => {
  console.error('❌ Fatal error:', err);
  client.destroy();
  process.exit(1);
});
