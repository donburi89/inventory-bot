// The "Claimed By" box: reading PQC's card, drawing the box, and edits at the same moment.
// npm test   (nothing is sent to Discord or Supabase: the post and the database row are stand-ins)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');

process.env.DISCORD_PQC_WEBHOOK_ID = '111';

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let row, card, post, thread, trail;
const db = {
  getThread:       async () => ({ ...row }),
  getThreadByPost: async (id) => id === row.thread_id ? { ...row } : null,
  saveClaim: async (_id, { claimedBy, claimedAt }) => { // same rule as the real query: only a newer card
    if (row.saveFails) throw new Error('database down');
    if (row.claimed_at && row.claimed_at >= claimedAt) return;
    if ((row.claimed_by ?? null) !== claimedBy) trail.push(claimedBy); // the database trigger does this
    Object.assign(row, { claimed_by: claimedBy, claimed_at: claimedAt });
  },
  saveClaimSteps: async () => {},
  getClaimPosts: async () => [row],
};
const file = require.resolve('../src/services/supabase');
require.cache[file] = { id: file, filename: file, loaded: true, exports: db };

const { readClaimCard, showClaim, catchUpClaims } = require('../src/bot/claims');
const { client } = require('../src/bot/discord-client');
const { editRequestCard } = require('../src/bot/utils/helpers');
const { requestCard, stage1OpsRow } = require('../src/bot/messages');

const plain = (payload) => JSON.parse(JSON.stringify(payload.components));
const starter = () => ({ // reads and edits take time, as in Discord
  channelId: '9', channel: post, embeds: card.embeds ?? [], components: card.components.map(c => ({ toJSON: () => c })),
  edit: async (payload) => { await wait(5); card = { components: plain(payload) }; },
});
const message = (names, at, extra = {}) => ({
  webhookId: '111', channelId: '9', channel: post, createdAt: new Date(at),
  embeds: [{ title: '🙋 Claimed in PQC', description: names }], ...extra,
});
// PQC posts a card: it is in the post, whether or not the bot hears about it
const posted = (names, at) => {
  const msg = message(names, at);
  msg.delete = async () => {
    if (post.archived) throw new Error('Thread is archived');
    thread = thread.filter(m => m !== msg);
  };
  thread.push(msg);
  return msg;
};
const left = () => thread.map(m => m.embeds[0].description);
const shown = () => JSON.stringify(card.components);
const box = () => card.components[1]?.components[0].content.replace(/\u202f/g, ' ');

beforeEach(() => {
  row = {
    submission_id: 'REQ-1', thread_id: '9', department: 'Operations', submitter_name: 'Pat', notes: 'For Cloning',
    items: [{ sku: 'T480', item_name: 'ThinkPad', qty: 14 }], created_at: '2026-12-21T01:10:00Z',
  };
  thread = [];
  trail = [];
  post = {
    id: '9', archived: false, setArchived: async (archived) => { post.archived = archived; },
    messages: { fetch: async () => new Collection([...thread].reverse().map((m, i) => [i, m])) },
    fetchStarterMessage: async () => { const msg = starter(); await wait(5); return msg; },
  };
  card = { components: plain(requestCard(row, 'TECH by **Ops**', [stage1OpsRow('REQ-1', 'Operations')])) };
});

test('only a card from the PQC webhook counts', () => {
  const at = '2026-12-21T01:42:00.000Z';
  assert.deepEqual(readClaimCard(message('Alex 10, Sam 4', at)), { claimedBy: 'Alex 10, Sam 4', claimedAt: at, steps: [], unread: 0 });
  assert.deepEqual(readClaimCard(message('Nobody holds a claim now.', at)), { claimedBy: null, claimedAt: at, steps: [], unread: 0 });
  assert.equal(readClaimCard(message('Fake 10', at, { webhookId: '222' })), null);
  assert.equal(readClaimCard(message('Fake 10', at, { webhookId: null })), null);
  assert.equal(readClaimCard(message('x', at, { embeds: [{ title: 'Something else', description: 'x' }] })), null);
  assert.equal(readClaimCard(message('x', at, { embeds: [] })), null);
});

test('the newer PQC card, with a line per person, gives the same list', () => {
  const read = (text) => readClaimCard(message(text, '2026-12-21T01:42:00Z')).claimedBy;
  const total = '\n-# 📦 ThinkPad · 14 of 14 units claimed';
  assert.equal(read(`👤 **Alex** · 10 units\n👤 **Mary Ann** · 1 unit\n🔍 **Kim\\_1** · 10 units (QC)${total}`), 'Alex 10, Mary Ann 1 · QC: Kim_1 10');
  assert.equal(read(`🔍 **Kim** · 2 units (QC)${total}`), 'QC: Kim 2');
  assert.equal(read(`⚪ Nobody holds a claim now${total}`), null);
});

test('claim, second claim, unclaim: the box follows, the rest of the card stays', async () => {
  assert.equal(box(), undefined); // never claimed: no box
  const before = card.components[0];
  await showClaim(posted('Alex 10', '2026-12-21T01:40:00Z'));
  await showClaim(posted('Alex 10, Sam 4 · QC: Kim_1 10', '2026-12-21T01:42:00Z'));
  assert.equal(box(), [
    '**🙋 Claimed By**', '👤 **Alex** · 10 units', '👤 **Sam** · 4 units', '🔍 **Kim\\_1** · 10 units (QC)',
    '-# 14 of 14 units claimed · 12/21 at 9:42 AM',
  ].join('\n'));
  assert.deepEqual(card.components[0], before);
  await showClaim(posted('Nobody holds a claim now.', '2026-12-21T01:50:00Z'));
  assert.equal(box(), '**🙋 Claimed By**\n⚪ Nobody holds a claim now\n-# 0 of 14 units claimed · 12/21 at 9:50 AM');
  assert.deepEqual(card.components[0], before);
});

test('one unit, QC only, and a text the bot does not know', async () => {
  await showClaim(posted('Mary Ann 1', '2026-12-21T01:40:00Z'));
  assert.match(box(), /👤 \*\*Mary Ann\*\* · 1 unit\n-# 1 of 14 units claimed/);
  await showClaim(posted('QC: Kim 2', '2026-12-21T01:41:00Z'));
  assert.match(box(), /By\*\*\n🔍 \*\*Kim\*\* · 2 units \(QC\)\n-# 0 of 14/);
  await showClaim(posted('Something new', '2026-12-21T01:42:00Z'));
  assert.match(box(), /👤 \*\*Something new\*\*\n/);
});

test('only the newest PQC card stays, and every list is saved first', async () => {
  const a = posted('Alex 10', '2026-12-21T01:40:00Z');
  const b = posted('Alex 7', '2026-12-21T01:41:00Z');
  await Promise.all([showClaim(b), showClaim(a)]); // heard in the wrong order
  assert.deepEqual(left(), ['Alex 7']);
  assert.deepEqual(trail, ['Alex 10', 'Alex 7']);
  assert.match(box(), /Alex\*\* · 7 units/);
});

test('cards missed while the bot was off, in an archived post', async () => {
  posted('Alex 10', '2026-12-21T01:40:00Z');
  posted('Alex 10, Sam 4', '2026-12-21T01:41:00Z');
  posted('Nobody holds a claim now.', '2026-12-21T01:42:00Z');
  post.archived = true;
  client.channels.fetch = async () => post;
  await catchUpClaims();
  assert.deepEqual(trail, ['Alex 10', 'Alex 10, Sam 4', null]);
  assert.deepEqual(left(), ['Nobody holds a claim now.']);
  assert.match(box(), /Nobody holds a claim now/);
  assert.equal(post.archived, true);
});

test('not allowed to delete, or not saved: nothing is lost', async () => {
  const old = posted('Alex 10', '2026-12-21T01:40:00Z');
  old.delete = async () => { throw new Error('Missing Permissions'); };
  await showClaim(posted('Alex 7', '2026-12-21T01:41:00Z'));
  assert.match(box(), /7 units/);
  assert.equal(left().length, 2);

  row.saveFails = true;
  await showClaim(posted('Alex 5', '2026-12-21T01:42:00Z'));
  assert.equal(left().length, 3);
  assert.match(box(), /7 units/);
});

test('a claim and a status change at the same moment both stay, in either order', async () => {
  const claim  = () => showClaim(posted('Alex 10', '2026-12-21T01:40:00Z'));
  const status = () => editRequestCard(starter(), { ...row }, 'RETURNED by **Ops**');
  for (const both of [[claim, status], [status, claim]]) {
    delete row.claimed_by; delete row.claimed_at; thread = [];
    await Promise.all(both.map(start => start()));
    assert.match(box(), /Alex\*\* · 10 units/);
    assert.match(shown(), /RETURNED by/);
    assert.doesNotMatch(shown(), /menu_REQ-1/); // the old menu must not come back
  }
});

test('a post from before the cards keeps its status and buttons', async () => {
  const button = { type: 1, components: [{ type: 2, style: 1, label: 'Old button', custom_id: 's2ops_returned_REQ-1' }] };
  card = { embeds: [{ fields: [{ name: 'Status', value: 'TECH by Ops' }] }], components: [button] };
  await showClaim(posted('Alex 10', '2026-12-21T01:40:00Z'));
  assert.match(shown(), /TECH by Ops.*Old button.*Alex/);
});

test('a problem never reaches the bot as a crash, and other posts are left alone', async () => {
  const before = shown();
  row.thread_id = 'another';
  await showClaim(posted('Alex 10', '2026-12-21T01:40:00Z'));
  assert.equal(shown(), before);
  row.thread_id = '9';
  post.fetchStarterMessage = async () => { throw new Error('Unknown Message'); };
  await showClaim(posted('Alex 10', '2026-12-21T01:40:00Z'));
});

test('the longest possible card fits in Discord\'s 4000 characters', () => {
  Object.assign(row, {
    claimed_by: 'Technician 10, '.repeat(270), claimed_at: '2026-12-21T01:40:00Z', notes: 'n'.repeat(3000),
    items: Array.from({ length: 60 }, (_, i) => ({ sku: `SKU-${i}`, item_name: 'x'.repeat(100), qty: 1000 })),
  });
  const parts = plain(requestCard(row, 's'.repeat(3000))).flatMap(container => container.components);
  const total = parts.reduce((sum, part) => sum + (part.content?.length ?? 0), 0);
  assert.ok(total <= 4000, `${total} characters`);
});
