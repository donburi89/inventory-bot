// Steps that must not lose or undo anything: a proof Discord refuses, a late Sunday popup, split roles, the form.
// npm test   (nothing is sent to Discord or Supabase: the post and the database row are stand-ins)
const { test, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, { DISCORD_SALES_ROLE_ID: '1', DISCORD_OPS_ROLE_ID: '2', DISCORD_MANAGEMENT_ROLE_ID: '3', DISCORD_TX_ROLE_ID: '4' });

let row;
const save = (fields) => { Object.assign(row, fields); };
const db = {
  getThread: async () => ({ ...row }),
  updateThreadStatus: async (_id, status, by) => save({ status, updated_by: by }),
  setPendingAction: async (_id, action, by) => save({ pending_action: action, pending_by: by }),
  setPendingResolution: async (_id, list, by) => save({
    status: 'RESOLVED_PENDING', item_resolutions: list, pending_action: 'RESOLVED', pending_by: by, updated_by: by, resolutions_draft: null,
  }),
  confirmPendingResolution: async () => save({ status: 'CONFIRMED:RESOLVED' }),
  saveResolutionDraft: async (_id, user, entries) => save({ resolutions_draft: { user_id: user, entries } }),
  getResolutionDraft: async () => row.resolutions_draft,
  releaseProof: async (_id, by) => { if (row.pending_by === by) save({ pending_by: null }); }, // same rule as the real query
  getNextRequestId: async () => { throw new Error('reached the database'); },
};
const file = require.resolve('../src/services/supabase');
require.cache[file] = { id: file, filename: file, loaded: true, exports: db };

const { handleModalSubmit } = require('../src/bot/handlers/modals');
const { handleButton } = require('../src/bot/handlers/buttons');
const router = require('../src/routes/submit');

// What Discord refuses in this test: 'photos', 'cards' or nothing
let refuse, posted;
const post = {
  id: '9', archived: false,
  send: async (payload) => {
    if (refuse?.includes('Sam')) { save({ pending_by: 'Sam' }); throw new Error('Discord is down'); }
    if (refuse === 'all' || (refuse === 'photos' && payload.content)) throw new Error('Discord is down');
    posted.push(payload);
    return { id: '100', url: 'https://discord.test/100', delete: async () => { posted.splice(posted.indexOf(payload), 1); } };
  },
  messages: { fetch: async () => new Map() },
  fetchStarterMessage: async () => ({
    id: '9', channelId: '9', channel: post, components: [], embeds: [],
    edit: async (payload) => { if (refuse === 'all' || refuse === 'edit') throw new Error('Discord is down'); posted.push(payload); },
  }),
};

// Someone with these roles uses a button, a menu or a popup. Returns what they are told.
async function act(run, customId, name, roles, inputs = {}) {
  const said = [];
  const say = async (reply) => { said.push(reply.content ?? reply); };
  const user = { id: name };
  const interaction = {
    customId, message: { id: '50', channelId: '9', channel: post, flags: { has: () => true }, components: [{ toJSON: () => ({ components: [] }) }] },
    member: { user, roles: { cache: new Map(roles.map(r => [r, true])) } },
    guild: { members: { fetch: async () => ({ displayName: name }) } },
    client: { guilds: { fetch: async () => ({ channels: { fetch: async () => post } }) } },
    fields: {
      getTextInputValue: (id) => inputs[id] ?? '',
      getUploadedFiles: () => new Map([['1', { url: 'https://cdn.test/photo.png' }]]),
    },
    deferReply: async () => {}, deleteReply: async () => {}, reply: say, editReply: say,
    showModal: async (modal) => { said.push(`popup ${modal.toJSON().custom_id}`); },
  };
  await run(interaction);
  return said.join('\n');
}
const popup = (...args) => act(handleModalSubmit, ...args);
const press = (...args) => act(handleButton, ...args);
const SALES = ['1'], OPS = ['2'], NOBODY = [];

beforeEach(() => {
  refuse = null; posted = [];
  row = {
    submission_id: 'REQ-1', thread_id: '9', department: 'Sales', submitter_name: 'Pat', notes: '', status: 'TRANSFERRED', updated_by: 'Ops',
    pending_action: null, pending_by: null, resolutions_draft: null, item_resolutions: null,
    items: [{ sku: 'T480', item_name: 'ThinkPad', qty: 2 }], created_at: '2026-12-21T01:10:00Z',
  };
});

for (const what of ['photos', 'all']) {
  test(`a proof that Discord refuses (${what}) can be sent again, also by a colleague`, async () => {
    refuse = what;
    assert.match(await popup('modal_s2_SOLD_REQ-1', 'Alex', SALES), /did not accept/);
    refuse = null;
    assert.match(await popup('modal_s2_SOLD_REQ-1', 'Sam', SALES), /submitted/);
    assert.equal(row.status, 'SOLD_PENDING');
    assert.equal(row.pending_by, 'Sam');
    assert.match(JSON.stringify(posted), /confirm_yes_REQ-1/); // Ops can check it
    assert.match(await popup('modal_s2_SOLD_REQ-1', 'Alex', SALES), /already sent proof/);
  });
}

test('a proof card whose photos Discord refuses is taken away again', async () => {
  refuse = 'photos';
  await popup('modal_s2_SOLD_REQ-1', 'Alex', SALES);
  assert.deepEqual(posted, []);
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T04:00:00Z') }); // a Sunday
  try {
    row.status = 'PENDING';
    await assert.rejects(popup('modal_sunday_TRANSFERRED_REQ-1', 'Alex', SALES), /Discord is down/);
    assert.deepEqual(posted, []);
  } finally { mock.timers.reset(); }
});

test('Ops still gets the proof when only the request card can\'t be redrawn', async () => {
  refuse = 'edit';
  assert.match(await popup('modal_s2_SOLD_REQ-1', 'Alex', SALES), /submitted/);
  assert.match(JSON.stringify(posted), /confirm_yes_REQ-1/);
  assert.equal(row.pending_by, 'Alex');
});

test('a refused proof does not free the proof of someone else', async () => {
  refuse = 'photos, while Sam sends one too';
  await popup('modal_s2_SOLD_REQ-1', 'Alex', SALES);
  assert.equal(row.pending_by, 'Sam');
});

test('a refused split proof keeps the typed numbers', async () => {
  const entries = [{ sku: 'T480', sold: 1, returned: 1 }];
  row.resolutions_draft = { user_id: 'Alex', entries };
  refuse = 'photos';
  await popup('modal_s2_RESOLVED_REQ-1', 'Alex', SALES);
  refuse = null;
  assert.match(await popup('modal_s2_RESOLVED_REQ-1', 'Alex', SALES), /submitted/);
  assert.equal(row.status, 'RESOLVED_PENDING');
  assert.deepEqual(row.item_resolutions, entries);
});

test('a Sunday popup sent late does not undo a newer step', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T04:00:00Z') }); // a Sunday
  try {
    for (const status of ['TECHTIME', 'SOLD_PENDING', 'REJECTED_BY_OPS', 'TRANSFERRED']) {
      row.status = status;
      assert.match(await popup('modal_sunday_TRANSFERRED_REQ-1', 'Alex', SALES), /already moved on/);
      assert.equal(row.status, status);
    }
    for (const status of ['PENDING', 'TRANSFERRED_SUNDAY']) { // the second: sent again after the photos failed
      row.status = status; posted = [];
      await popup('modal_sunday_TRANSFERRED_REQ-1', 'Alex', SALES);
      assert.equal(row.status, 'TRANSFERRED_SUNDAY');
      assert.match(JSON.stringify(posted), /s2_sold_REQ-1/);
    }
  } finally { mock.timers.reset(); }
});

test('only Sales splits with proof, only Ops splits without', async () => {
  const typed = { sku_0: '1 Sold, 1 Returned' };
  for (const [prefix, roles] of [['s2ops', NOBODY], ['s2ops', SALES], ['anything', SALES], ['s2', NOBODY], ['s2', OPS]]) {
    assert.match(await press(`continue_split_1_${prefix}_REQ-1`, 'Eve', roles), /can't split/);
    assert.match(await popup(`modal_split_1_${prefix}_REQ-1`, 'Eve', roles, typed), /can't split/);
  }
  assert.match(await press('s2_splitproof_REQ-1', 'Eve', NOBODY), /Only Sales/);
  assert.equal(row.status, 'TRANSFERRED');
  assert.equal(row.resolutions_draft, null);

  assert.match(await press('continue_split_1_s2_REQ-1', 'Alex', SALES), /popup modal_split/);
  assert.match(await popup('modal_split_1_s2_REQ-1', 'Alex', SALES, typed), /Split breakdown saved/);
  assert.match(await press('s2_splitproof_REQ-1', 'Alex', SALES), /popup modal_s2_RESOLVED/);
  assert.match(await press('continue_split_1_s2ops_REQ-1', 'Boss', OPS), /popup modal_split/);
});

test('the form refuses a text no real request has, before anything is saved', async () => {
  const submit = router.stack[0].route.stack[0].handle;
  const send = async (body) => {
    let answer;
    const res = { status: (code) => ({ json: (b) => { answer = [code, b.error]; } }), json: () => { answer = [200]; } };
    await submit({ body: { department: 'Sales', name: 'Pat', notes: '', items: [{ sku: 'T480', qty: 1 }], ...body } }, res);
    return answer;
  };
  assert.equal((await send({ name: 'x'.repeat(101) }))[0], 400);
  assert.equal((await send({ department: { a: 1 } }))[0], 400);
  assert.equal((await send({ items: [{ sku: 'x'.repeat(101), qty: 1 }] }))[0], 400);
  assert.equal((await send({}))[0], 500); // a normal one goes on to the (stand-in) database
});
