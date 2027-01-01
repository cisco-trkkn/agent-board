'use strict';
// The liveness mark and the ❓ reply (lib/liveness.js): no fresh lead state means "can't tell", never "down".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { E, readState, pick, replyLine } = require('../lib/liveness');

const AT = Date.parse('2026-12-24T23:58:00Z'); // 181 s later is the next day
const state = (s, o = {}) => ({ at: '2026-12-24T23:58:00Z', state: s, since: '2026-12-24T23:58:00Z', tool: null, queued: 0, last_read_text: null, last_read_message_id: null, holder: s !== 'down', reason: s === 'down' ? 'bot not held' : null, window: 'claude', ...o });
const target = { id: '900', text: 'are you there?', answered: false };
const CANNOT_TELL = "can't tell if the lead is up: no fresh lead state (engine not running?)";

// mutation: return E.down for a stale state -> every case here fails
test('a missing, unreadable or 181 s old state is ❔, whatever the old state said', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dblive-'));
  try {
    const file = path.join(dir, 'lead-state.json');
    assert.strictEqual(pick(readState(file), target, AT), '❔', 'missing');
    for (const text of ['{not json', '[]', '{}', '{"state":"down","at":"soon"}']) {
      fs.writeFileSync(file, text);
      assert.strictEqual(pick(readState(file), target, AT), '❔', text);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  for (const s of ['down', 'needs_you', 'busy', 'ready']) assert.strictEqual(pick(state(s), target, AT + 181 * 1000), '❔', s);
  assert.strictEqual(pick(state('ready'), { ...target, answered: true }, AT + 181 * 1000), '❔', 'answered');
});

// mutation: return E.unknown for `down` too -> the first line fails; compare with >= STALE_MS -> the 180 s line fails
test('a fresh state keeps its marks: down is ⚠️, up is as before', () => {
  assert.strictEqual(pick(state('down'), target, AT), '⚠️');
  assert.strictEqual(pick(state('down'), target, AT + 180 * 1000), '⚠️');
  assert.strictEqual(pick(state('needs_you'), target, AT), E.needs);
  assert.strictEqual(pick(state('ready'), { ...target, answered: true }, AT), E.answered);
  assert.strictEqual(pick(state('ready', { last_read_message_id: '900' }), target, AT), E.read);
  assert.strictEqual(pick(state('busy'), target, AT), E.busy);
  assert.strictEqual(pick(state('ready'), target, AT), E.posted);
});

test('the ❓ reply says it cannot tell when there is no fresh state, and down only when the state says so', () => {
  assert.strictEqual(replyLine(null, AT), CANNOT_TELL);
  assert.strictEqual(replyLine(state('down'), AT + 181 * 1000), CANNOT_TELL);
  assert.match(replyLine(state('down'), AT), /^down: bot not held since \d\d:\d\d$/);
});
