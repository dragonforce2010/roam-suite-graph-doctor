import assert from 'node:assert/strict';
import test from 'node:test';
import { blockCount, componentArgs, diffWords, expandRestores, inverse, isDarkBackground, luminance, pushRecord, uidFromBlockId } from '../packages/core/src/v2/model.ts';
import type { BlockSnapshot, Change, ChangeRecord } from '../packages/core/src/v2/model.ts';

test('inverse undoes every change kind in reverse order', () => {
  const changes: Change[] = [
    { kind: 'update', uid: 'aaaaaaaaa', before: 'old', after: 'new' },
    { kind: 'create', uid: 'bbbbbbbbb', parent: 'ppppppppp', order: 2, string: 'made' },
    { kind: 'move', uid: 'ccccccccc', from: { parent: 'p1xxxxxxx', order: 0 }, to: { parent: 'p2xxxxxxx', order: 3 } },
    { kind: 'rename-page', uid: 'ddddddddd', before: 'Meeting', after: 'meetings' },
    { kind: 'delete-page', uid: 'eeeeeeeee', title: 'meeting' },
  ];
  assert.deepEqual(inverse(changes), [
    { kind: 'create-page', uid: 'eeeeeeeee', title: 'meeting' },
    { kind: 'rename-page', uid: 'ddddddddd', before: 'meetings', after: 'Meeting' },
    { kind: 'move', uid: 'ccccccccc', from: { parent: 'p2xxxxxxx', order: 3 }, to: { parent: 'p1xxxxxxx', order: 0 } },
    { kind: 'delete', parent: 'ppppppppp', order: 2, snapshot: { uid: 'bbbbbbbbb', string: 'made', children: [] } },
    { kind: 'update', uid: 'aaaaaaaaa', before: 'new', after: 'old' },
  ]);
});

test('undoing a delete restores the whole subtree with original uids and order', () => {
  const snapshot: BlockSnapshot = { uid: 'root00001', string: 'root', children: [{ uid: 'kid000001', string: 'a', children: [{ uid: 'grand0001', string: 'deep', children: [] }] }, { uid: 'kid000002', string: 'b', children: [] }] };
  const undo = inverse([{ kind: 'delete', parent: 'page00001', order: 1, snapshot }]);
  const expanded = expandRestores(undo, new Map([[snapshot.uid, snapshot]]));
  assert.deepEqual(expanded.map(c => c.kind === 'create' ? [c.uid, c.parent, c.order, c.string] : c.kind), [
    ['root00001', 'page00001', 1, 'root'], ['kid000001', 'root00001', 0, 'a'], ['grand0001', 'kid000001', 0, 'deep'], ['kid000002', 'root00001', 1, 'b'],
  ]);
  assert.equal(blockCount([{ kind: 'delete', parent: 'page00001', order: 1, snapshot }]), 4);
});

test('change log keeps the newest 20 records', () => {
  let log: ChangeRecord[] = [];
  for (let i = 0; i < 25; i++) log = pushRecord(log, { id: `r${i}`, label: 'x', at: i, changes: [] });
  assert.equal(log.length, 20);
  assert.equal(log[0].id, 'r24');
  assert.equal(log.at(-1)?.id, 'r5');
});

test('word diff marks removed and added runs', () => {
  assert.deepEqual(diffWords('see [[Meeting]] notes', 'see [[meetings]] notes').map(p => `${p.op}:${p.text}`), ['same:see ', 'del:[[Meeting]]', 'add:[[meetings]]', 'same: notes']);
  // (seen in Roam) multi-word references were split at spaces and the preview read as gibberish.
  assert.deepEqual(diffWords('in [[customer interviews]] and', 'in [[Customer Interview]] and').map(p => `${p.op}:${p.text}`), ['same:in ', 'del:[[customer interviews]]', 'add:[[Customer Interview]]', 'same: and']);
});

test('component arguments parse plain, bracketed and repeated components', () => {
  assert.deepEqual(componentArgs('{{mindmap}}', 'mindmap'), []);
  assert.deepEqual(componentArgs('x {{[[audio-clip]]: [[Ep 1]] | 00:01–00:03.5}} y', 'audio-clip'), ['[[Ep 1]]', '00:01–00:03.5']);
  assert.deepEqual(componentArgs('{{metric: A}} {{metric: B | 30d}}', 'metric', 1), ['B', '30d']);
  assert.equal(componentArgs('{{mindmapx}}', 'mindmap'), null);
});

test('dark detection uses the first opaque Roam background', () => {
  assert.equal(luminance('rgba(0, 0, 0, 0)'), null);
  assert.equal(isDarkBackground(['rgba(0, 0, 0, 0)', 'rgb(32, 43, 51)']), true);
  assert.equal(isDarkBackground(['rgb(255, 255, 255)']), false);
  assert.equal(isDarkBackground([]), false);
});

test('block uid comes from the end of Roam block element ids', () => {
  assert.equal(uidFromBlockId('block-input-ABCdef123-body-outline-dmlaunch1-dmfinding'), 'dmfinding');
  assert.equal(uidFromBlockId('block-input-x-9_a-B-c_D1'), '9_a-B-c_D1'.slice(-9));
  assert.equal(uidFromBlockId(''), null);
});

test('counts read naturally in English (seen in Roam: "1 references")', async () => {
  const { plural } = await import('../packages/core/src/v2/model.ts');
  assert.equal(plural(1, 'reference', 'references'), '1 reference');
  assert.equal(plural(0, 'reference', 'references'), '0 references');
  assert.equal(plural(12, 'change', 'changes'), '12 changes');
});

test('accent colour follows the Roam theme link colour, falling back when it is grey or missing', async () => {
  const { pickAccent } = await import('../packages/core/src/v2/model.ts');
  assert.equal(pickAccent(['rgb(16, 107, 163)']), 'rgb(16, 107, 163)');
  assert.equal(pickAccent(['rgba(0, 0, 0, 0)', 'rgb(128, 128, 128)', 'rgb(200, 80, 40)']), 'rgb(200, 80, 40)');
  assert.equal(pickAccent(['rgb(120, 120, 120)']), null);
  assert.equal(pickAccent([]), null);
});

test('sample pages become ordered create steps with nested children', async () => {
  const { sampleSteps } = await import('../packages/core/src/v2/model.ts');
  let n = 0; const uid = () => `s${String(++n).padStart(8, '0')}`;
  const steps = sampleSteps('page00001', ['one', { text: 'two', children: ['two.a', { text: 'two.b', children: ['deep'] }] }, 'three'], uid);
  assert.deepEqual(steps.map(s => [s.parent, s.order, s.string]), [
    ['page00001', 0, 'one'], ['page00001', 1, 'two'], ['s00000002', 0, 'two.a'], ['s00000002', 1, 'two.b'], ['s00000004', 0, 'deep'], ['page00001', 2, 'three'],
  ]);
  assert.ok(steps.every(s => /^s\d{8}$/.test(s.uid)));
});

// Review of Depot PR #1608: "How to speak | TED" was cut at the bar.
test('a bar or a brace inside a page title belongs to the title', () => {
  assert.deepEqual(componentArgs('{{audio-clip: [[How to speak | TED]] 00:05–00:10}}', 'audio-clip'), ['[[How to speak | TED]] 00:05–00:10']);
  assert.deepEqual(componentArgs('x {{audio-clip: [[a } b]] 00:05}} {{[[audio-clip]]: [[c }} d]] | 00:06}} y', 'audio-clip', 1), ['[[c }} d]]', '00:06']);
  assert.deepEqual(componentArgs('{{audio-clip: [[a } b]] 00:05}}', 'audio-clip'), ['[[a } b]] 00:05']);
  assert.deepEqual(componentArgs('{{metric: a } b | c}}', 'metric'), ['a } b', 'c']);
  assert.equal(componentArgs('{{metric: never closed', 'metric'), null);
});
