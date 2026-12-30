import test from 'node:test';
import assert from 'node:assert/strict';
import { createWrites } from '../packages/core/src/v2/writes.ts';
import { LOG_CHARS, pushRecord } from '../packages/core/src/v2/model.ts';
import type { ChangeRecord } from '../packages/core/src/v2/model.ts';
import { fakeGraph } from './fixtures/fake-graph.ts';

// Reviews of Depot PRs #1606 and #1608: fixes were written from text that was read much earlier.
function setup(pages: Record<string, string[]>) {
  const g = fakeGraph(pages);
  let log: ChangeRecord[] = [];
  const writes = createWrites({ api: g.api, read: () => log, save: async next => { log = next; } });
  return { g, writes };
}

test('apply skips a block that changed after the scan, reports it and logs only what ran (#1606)', async () => {
  const { g, writes } = setup({ P: ['one', 'two'] });
  const [one, two] = [g.find('one'), g.find('two')];
  await g.api.data.block.update({ block: { uid: one, string: 'one, edited since' } });
  const rec = await writes.apply('fix', [{ kind: 'update', uid: one, before: 'one', after: 'ONE' }, { kind: 'update', uid: two, before: 'two', after: 'TWO' }]);
  assert.equal(g.text(one), 'one, edited since');
  assert.equal(g.text(two), 'TWO');
  assert.deepEqual([rec.changes.length, rec.skipped.length], [1, 1]);
  assert.deepEqual(writes.log()[0].changes.map(c => c.kind === 'update' && c.uid), [two]);
  await writes.apply('nothing', [{ kind: 'update', uid: one, before: 'one', after: 'ONE' }]);
  assert.equal(writes.log().length, 1);
});

test('a page that got content or references after the scan is not deleted (#1606)', async () => {
  const { g, writes } = setup({ Empty: [], 'Now used': [], Filled: [], P: ['see [[Now used]]'] });
  const remove = (title: string) => writes.apply('delete', [{ kind: 'delete-page', ...g.page(title)! }]);
  await g.api.data.block.create({ location: { 'parent-uid': g.page('Filled')!.uid, order: 0 }, block: { string: 'written since' } });
  assert.equal((await remove('Filled')).skipped.length, 1);
  assert.equal((await remove('Now used')).skipped.length, 1);
  assert.equal((await remove('Empty')).changes.length, 1);
  assert.ok(g.page('Filled') && g.page('Now used') && !g.page('Empty'));
});

test('deleting, moving and creating check the live graph too', async () => {
  const { g, writes } = setup({ P: ['branch', 'other'] });
  const p = g.page('P')!.uid, branch = g.find('branch'), other = g.find('other');
  const snapshot = writes.snapshot(branch)!;
  await g.api.data.block.create({ location: { 'parent-uid': branch, order: 0 }, block: { string: 'a new child' } });
  assert.equal((await writes.apply('delete', [{ kind: 'delete', parent: p, order: 0, snapshot }])).skipped.length, 1);
  assert.equal((await writes.apply('move', [{ kind: 'move', uid: other, from: { parent: branch, order: 0 }, to: { parent: p, order: 0 } }])).skipped.length, 1);
  assert.equal((await writes.apply('create', [{ kind: 'create', uid: other, parent: p, order: 0, string: 'x' }])).skipped.length, 1);
  assert.equal(g.text(other), 'other');
});

test('undo restores everything, including folding and headings', async () => {
  const { g, writes } = setup({ P: ['branch', 'text'] });
  const branch = g.find('branch');
  await g.api.data.block.create({ location: { 'parent-uid': branch, order: 0 }, block: { uid: 'child0001', string: 'child', heading: 2, open: false } });
  const before = g.dump();
  const rec = await writes.apply('both', [{ kind: 'delete', parent: g.page('P')!.uid, order: 0, snapshot: writes.snapshot(branch)! }, { kind: 'update', uid: g.find('text'), before: 'text', after: 'changed' }]);
  assert.notEqual(g.dump(), before);
  assert.deepEqual(await writes.undo(rec.id), { undone: 2, conflicts: 0 });
  assert.equal(g.dump(), before);
  assert.equal(writes.log().length, 0);
});

test('after a partial undo the conflicting change stays in the log with its original text (#1606)', async () => {
  const { g, writes } = setup({ P: ['one', 'two'] });
  const [one, two] = [g.find('one'), g.find('two')];
  const rec = await writes.apply('fix', [{ kind: 'update', uid: one, before: 'one', after: 'ONE' }, { kind: 'update', uid: two, before: 'two', after: 'TWO' }]);
  await g.api.data.block.update({ block: { uid: one, string: 'ONE, edited since' } });
  assert.deepEqual(await writes.undo(rec.id), { undone: 1, conflicts: 1 });
  assert.equal(g.text(two), 'two');
  assert.deepEqual(writes.log()[0].changes, [{ kind: 'update', uid: one, before: 'one', after: 'ONE' }]);
  await g.api.data.block.update({ block: { uid: one, string: 'ONE' } });
  assert.deepEqual(await writes.undo(rec.id), { undone: 1, conflicts: 0 });
  assert.equal(g.text(one), 'one');
  assert.equal(writes.log().length, 0);
});

test('a write that fails halfway leaves a log of what ran, so it can be undone', async () => {
  const { g, writes } = setup({ P: ['one', 'two'] });
  const update = g.api.data.block.update; let calls = 0;
  g.api.data.block.update = async args => { if (++calls === 2) throw new Error('offline'); return update(args); };
  await assert.rejects(writes.apply('fix', [{ kind: 'update', uid: g.find('one'), before: 'one', after: 'ONE' }, { kind: 'update', uid: g.find('two'), before: 'two', after: 'TWO' }]), /offline/);
  assert.equal(writes.log()[0].changes.length, 1);
  await writes.undo(writes.log()[0].id);
  assert.ok(g.find('one') && g.find('two'));
});

test('the change log is bounded by size; the newest record always stays (#1606)', () => {
  const record = (id: string, chars: number): ChangeRecord => ({ id, label: id, at: 0, changes: [{ kind: 'update', uid: id, before: 'x'.repeat(chars), after: '' }] });
  let log: ChangeRecord[] = [];
  for (let i = 0; i < 10; i++) log = pushRecord(log, record(`r${i}`, 60_000));
  assert.deepEqual(log.map(r => r.id), ['r9', 'r8', 'r7']);
  assert.ok(JSON.stringify(log).length <= LOG_CHARS + 2);
  assert.deepEqual(pushRecord(log, record('huge', LOG_CHARS * 2)).map(r => r.id), ['huge']);
});
