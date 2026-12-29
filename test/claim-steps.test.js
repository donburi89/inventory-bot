// PQC's steps in the history, back to PENDING after the last unclaim, and "Units given" by Operations.
// npm test   (nothing is sent to Discord or Supabase: the post and the database row are stand-ins)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');

Object.assign(process.env, { DISCORD_PQC_WEBHOOK_ID: '111', DISCORD_OPS_ROLE_ID: '2', DISCORD_MANAGEMENT_ROLE_ID: '3' });

let row, history, top, thread, post, refuse, meanwhile;
const same = (a, b) => (a ?? null) === (b ?? null);
const db = { // same rules as the real queries and triggers
  getThread:       async () => ({ ...row }),
  getThreadByPost: async () => ({ ...row }),
  getClaimPosts:   async () => [row],
  saveClaim: async (_id, { claimedBy, claimedAt }) => {
    if (row.claimed_at && row.claimed_at >= claimedAt) return;
    Object.assign(row, { claimed_by: claimedBy, claimed_at: claimedAt });
  },
  saveClaimSteps: async (_id, steps) => {
    for (const step of steps) if (!history.some(h => h.number === step.number)) history.push(step);
  },
  undoTech: async (seen) => {
    meanwhile?.();
    if (row.status !== 'TECH' || row.claimed_by || !same(row.claimed_at, seen.claimed_at) || !same(row.units_given_at, seen.units_given_at)) return false;
    Object.assign(row, { status: 'PENDING', updated_by: 'PQC' });
    return true;
  },
  setUnitsGiven: async (_id, by) => {
    if (row.status !== 'TECH') return false;
    Object.assign(row, { units_given_at: 'now', updated_by: by });
    return true;
  },
  getTitleUpdates: async () => [],
};
const file = require.resolve('../src/services/supabase');
require.cache[file] = { id: file, filename: file, loaded: true, exports: db };

const { showClaim, catchUpClaims } = require('../src/bot/claims');
const { client } = require('../src/bot/discord-client');
const { handleButton } = require('../src/bot/handlers/buttons');
const { requestCard, stage1OpsRow, stage2OpsRow, opsNoteRow, updateCard } = require('../src/bot/messages');

const plain = (payload) => JSON.parse(JSON.stringify(payload.components));
const message = (id, components) => {
  const msg = {
    id, channelId: '9', channel: post, author: { bot: true }, embeds: [], flags: { has: () => true },
    components: components.map(c => ({ toJSON: () => c })),
    edit: async (payload) => {
      if (refuse) throw new Error('Discord is down');
      msg.components = plain(payload).map(c => ({ toJSON: () => c }));
    },
    delete: async () => { thread = thread.filter(m => m !== msg); },
  };
  return msg;
};
// PQC's card: the whole list, and what happened
const pqc = (names, at, steps = []) => {
  const msg = Object.assign(message(String(100 + thread.length), []), {
    webhookId: '111', createdAt: new Date(at),
    embeds: [{ title: '🙋 Claimed in PQC', description: names, fields: steps.length ? [{ name: 'Steps', value: steps.join('\n') }] : [] }],
  });
  thread.push(msg);
  return msg;
};
const NOBODY = '⚪ Nobody holds a claim now\n-# 📦 ThinkPad · 0 of 14 units claimed';
const T = Date.parse('2026-12-29T01:00:00Z') / 1000;
const text = (msg) => JSON.stringify(msg.components.map(c => c.toJSON()));
const cards = () => thread.filter(m => !m.webhookId);

beforeEach(() => {
  refuse = false; meanwhile = null; history = []; thread = [];
  row = {
    submission_id: 'REQ-1', thread_id: '9', department: 'Operations', submitter_name: 'Pat', notes: 'For Cloning', status: 'TECH',
    items: [{ sku: 'T480', item_name: 'ThinkPad', qty: 14 }], created_at: '2026-12-29T00:00:00Z',
    claimed_by: 'Alex 10, Sam 4', claimed_at: '2026-12-29T00:30:00.000Z', units_given_at: '2026-12-29T01:00:00.000Z',
  };
  post = {
    id: '9', archived: false, setArchived: async (archived) => { post.archived = archived; },
    send: async (payload) => {
      if (refuse) throw new Error('Discord is down');
      const msg = message(String(100 + thread.length), plain(payload));
      thread.push(Object.assign(msg, { payload }));
      return msg;
    },
    messages: { fetch: async () => new Collection([...thread].reverse().map(m => [m.id, m])) },
    fetchStarterMessage: async () => top,
  };
  top = message('9', plain(requestCard(row, 'TECH by **Ops**')));
  thread.push(message('100', plain(updateCard({ color: 1, title: 'TECH', by: 'Ops', rows: [stage2OpsRow('REQ-1', 'TECH', 'Operations'), opsNoteRow('REQ-1')] }))));
});

test('every step goes in the history once, with who, how many units and when', async () => {
  const steps = [
    `#812 · Received: **Alex** 3 of 5 units · <t:${T}:f>`,
    `#813 · Back to Operations: **Mary\\_Ann** 1 unit · <t:${T + 60}:f>`,
    `#814 · Ready to Return: **Alex** 3 units · <t:${T + 120}>`,
  ];
  await showClaim(pqc('👤 **Alex** · 3 units', '2026-12-29T01:03:00Z', steps));
  await showClaim(pqc('👤 **Alex** · 3 units', '2026-12-29T01:04:00Z', steps)); // PQC sent it again
  assert.deepEqual(history, [
    { number: 812, type: 'RECEIVED', value: 'Alex 3 of 5', at: '2026-12-29T01:00:00.000Z' },
    { number: 813, type: 'BACK', value: 'Mary_Ann 1', at: '2026-12-29T01:01:00.000Z' },
    { number: 814, type: 'READY', value: 'Alex 3', at: '2026-12-29T01:02:00.000Z' },
  ]);
  assert.equal(thread.filter(m => m.webhookId).length, 1);
  assert.equal(row.status, 'TECH');
});

test('a card with a step the bot can\'t read is kept, and the rest still works', async () => {
  await showClaim(pqc('👤 **Alex** · 10 units', '2026-12-29T01:03:00Z', ['Something new', `#1 · Received: **Alex** 10 of 10 units · <t:${T}:f>`]));
  await showClaim(pqc('👤 **Alex** · 9 units', '2026-12-29T01:04:00Z'));
  assert.equal(history.length, 1);
  assert.equal(row.claimed_by, 'Alex 9');
  assert.equal(thread.filter(m => m.webhookId).length, 2);
});

test('the last unclaim takes the request back to PENDING, with the menu of a new request', async () => {
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z', [`#815 · Back to Operations: **Alex** 10 units · <t:${T}:f>`]));
  assert.equal(row.status, 'PENDING');
  assert.equal(row.updated_by, 'PQC');
  assert.equal(history[0].type, 'BACK');
  assert.match(text(top), /Back to \*\*PENDING\*\*.*s1_tech_REQ-1.*opsnote_add_REQ-1.*Nobody holds a claim now/);
  assert.doesNotMatch(text(thread[0]), /s2ops_/); // the TECH card lost its menu, and keeps its text
  assert.match(text(thread[0]), /TECH/);
  const [, notice] = cards();
  assert.match(text(notice), /Back to PENDING.*<@&2>/);
  assert.deepEqual(notice.payload.allowedMentions.roles, ['2']);
});

test('nobody is told twice, also after a restart', async () => {
  client.channels.fetch = async () => post;
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z'));
  await catchUpClaims();
  await showClaim(pqc(NOBODY, '2026-12-29T01:11:00Z'));
  assert.equal(cards().length, 2); // the TECH card and one notice
});

test('someone else still works on it: it stays in TECH', async () => {
  await showClaim(pqc('👤 **Alex** · 10 units', '2026-12-29T01:10:00Z', [`#816 · Back to Operations: **Sam** 4 units · <t:${T}:f>`]));
  assert.equal(row.status, 'TECH');
  assert.deepEqual(history.map(h => h.value), ['Sam 4']);
  assert.match(text(thread[0]), /s2ops_given_REQ-1/);
});

test('an unclaim from before TECH does not undo TECH, also when it is read again', async () => {
  client.channels.fetch = async () => post;
  pqc(NOBODY, '2026-12-29T00:50:00Z');
  await catchUpClaims();
  assert.equal(row.claimed_by, null);
  assert.equal(row.status, 'TECH');
});

test('TECH since before this version, other departments, and closed requests', async () => {
  row.units_given_at = null;
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z'));
  assert.equal(row.status, 'PENDING');
  for (const change of [{ department: 'Tech', status: 'TECH' }, { status: 'CONFIRMED:RETURNED' }, { status: 'TECHTIME' }]) {
    Object.assign(row, { department: 'Operations', claimed_by: 'Alex 1', claimed_at: '2026-12-29T00:30:00.000Z' }, change);
    const { status } = row;
    await showClaim(pqc(NOBODY, '2026-12-29T01:20:00Z'));
    assert.equal(row.status, status);
  }
});

test('Operations chooses TECH at the same moment: TECH stays', async () => {
  meanwhile = () => { row.units_given_at = '2026-12-29T01:10:05.000Z'; };
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z'));
  assert.equal(row.status, 'TECH');
  assert.match(text(thread[0]), /s2ops_returned_REQ-1/);
});

test('Discord refuses the new menu: the next card or a restart brings it', async () => {
  client.channels.fetch = async () => post;
  refuse = true;
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z'));
  assert.equal(row.status, 'PENDING');
  assert.doesNotMatch(text(top), /s1_tech/);
  refuse = false;
  await catchUpClaims();
  assert.match(text(top), /s1_tech_REQ-1/);
  assert.equal(cards().length, 2);
});

test('an archived post opens again when it goes back to PENDING', async () => {
  post.archived = true;
  await showClaim(pqc(NOBODY, '2026-12-29T01:10:00Z'));
  assert.equal(post.archived, false);
});

test('a claim while PENDING keeps the menu', async () => {
  Object.assign(row, { status: 'PENDING', claimed_by: null, claimed_at: null, units_given_at: null });
  top = message('9', plain(requestCard(row, '🔴 PENDING', [stage1OpsRow('REQ-1', 'Operations')])));
  await showClaim(pqc('👤 **Alex** · 14 units', '2026-12-29T01:10:00Z'));
  await showClaim(pqc(NOBODY, '2026-12-29T01:11:00Z'));
  assert.match(text(top), /🔴 PENDING.*s1_tech_REQ-1/);
  assert.equal(cards().length, 1);
});

// ─── Units given ─────────────────────────────────────────────────────────────
async function press(roles) {
  const said = [];
  const say = async (reply) => { said.push(reply.content); };
  await handleButton({
    customId: 's2ops_given_REQ-1', message: thread[0],
    member: { user: { id: 'Boss' }, roles: { cache: new Map(roles.map(r => [r, true])) } },
    guild: { members: { fetch: async () => ({ displayName: 'Boss' }) } },
    deferReply: async () => {}, deleteReply: async () => {}, reply: say, editReply: say,
  });
  return said.join('\n');
}

test('only a TECH request of Operations has "Units given"', () => {
  const has = (status, department) => /s2ops_given/.test(JSON.stringify(stage2OpsRow('REQ-1', status, department)));
  assert.equal(has('TECH', 'Operations'), true);
  assert.equal(has('TECH', 'Tech'), false);
  assert.equal(has('TRANSFERRED', 'Operations'), false);
});

test('Units given: saved, shown in the post, and the menu stays', async () => {
  assert.equal(await press(['2']), '');
  assert.equal(row.units_given_at, 'now');
  assert.equal(row.updated_by, 'Boss');
  assert.equal(row.status, 'TECH');
  assert.match(text(cards()[1]), /Units given.*Alex 10, Sam 4.*Boss/);
  assert.match(text(thread[0]), /s2ops_given_REQ-1/);
});

test('Units given is refused: no role, no claim, no longer in TECH, closed', async () => {
  const before = row.units_given_at;
  assert.match(await press(['1']), /Only Ops/);
  row.claimed_by = null;
  assert.match(await press(['2']), /No Technician holds a claim/);
  Object.assign(row, { claimed_by: 'Alex 10', status: 'PENDING' });
  assert.match(await press(['2']), /no longer in TECH/);
  row.status = 'CANCELLED';
  assert.match(await press(['2']), /already been finalized/);
  assert.equal(row.units_given_at, before);
  assert.equal(cards().length, 1);
});
