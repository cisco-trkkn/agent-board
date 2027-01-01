'use strict';
// lib/projects.js: the project folders that claim a channel.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { withChannel } = require('../lib/projects');

function root(t, folders) {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'dbp-'));
  t.after(() => fs.rmSync(r, { recursive: true, force: true }));
  for (const [name, bridge] of Object.entries(folders)) {
    fs.mkdirSync(path.join(r, name));
    if (bridge !== null) fs.writeFileSync(path.join(r, name, 'bridge.json'), typeof bridge === 'string' ? bridge : JSON.stringify(bridge));
  }
  return r;
}

test('the folder whose bridge.json names the channel, whatever its type', (t) => {
  const r = root(t, { alpha: { channel: '11' }, 'be.ta-2': { channel: 22 } });
  assert.deepStrictEqual([withChannel(r, '11'), withChannel(r, '22'), withChannel(r, '33')], [['alpha'], ['be.ta-2'], []]);
});

test('a folder added later is found by the next call', (t) => {
  // mutation: read the folders once and keep them -> the second call finds nothing
  const r = root(t, { alpha: { channel: '11' } });
  assert.deepStrictEqual(withChannel(r, '22'), []);
  fs.mkdirSync(path.join(r, 'beta'));
  fs.writeFileSync(path.join(r, 'beta', 'bridge.json'), JSON.stringify({ channel: '22' }));
  assert.deepStrictEqual(withChannel(r, '22'), ['beta']);
});

test('two folders with the channel are both named', (t) => {
  const r = root(t, { beta: { channel: '11' }, alpha: { channel: '11' } });
  assert.deepStrictEqual(withChannel(r, '11'), ['alpha', 'beta']);
});

test('shared folders are no projects', (t) => {
  // mutation: drop the PROJECT_RE filter -> _spare is named
  const r = root(t, { _spare: { channel: '11' } });
  assert.deepStrictEqual(withChannel(r, '11'), []);
});

test('a folder without a readable channel never matches, and no channel matches nothing', (t) => {
  // mutation: drop the empty-id check -> the folders without a channel match a missing id
  const r = root(t, { a: {}, b: null, c: 'not json', d: 'null', e: { channel: '' } });
  for (const id of [undefined, null, '', '11']) assert.deepStrictEqual(withChannel(r, id), [], String(id));
  assert.deepStrictEqual(withChannel(path.join(r, 'gone'), '11'), []);
});
