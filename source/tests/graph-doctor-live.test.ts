import test from 'node:test';
import assert from 'node:assert/strict';
import { createWrites } from '../packages/core/src/v2/writes.ts';
import type { ChangeRecord } from '../packages/core/src/v2/model.ts';
import { liveBrokenRefs, liveMentions, liveMerge } from '../packages/graph-doctor/src/live.ts';
import { duplicateGroups, mentionTerms, mergeChanges, unlinkedMentions } from '../packages/graph-doctor/src/model.ts';
import { fakeGraph } from './fixtures/fake-graph.ts';

// Review of Depot PR #1606: every queue item was built from the first scan.
function setup(pages: Record<string, string[]>) {
  const g = fakeGraph(pages);
  let log: ChangeRecord[] = [];
  const writes = createWrites({ api: g.api, read: () => log, save: async next => { log = next; } });
  const pageList = Object.keys(pages).map(t => g.page(t)!);
  const refs = new Map(pageList.map(p => [p.uid, (g.api.pull('', [':block/uid', p.uid])[':block/_refs'] ?? []).length]));
  return { g, writes, pageList, refs };
}

test('two fixes on one block: the second keeps the first and does not restore a deleted page', async () => {
  const start = 'See [[meeting notes]] with Ana Lopez and ((gonegone1))';
  const { g, writes, pageList, refs } = setup({ 'Meeting Notes': ['x'], 'meeting notes': [], 'Ana Lopez': ['bio'], P: [start, '[[Meeting Notes]]', '[[Meeting Notes]] again', '[[Ana Lopez]]'] });
  const uid = g.find(start), scan = g.blocks();
  const [group] = duplicateGroups(pageList, refs);
  const mentions = unlinkedMentions(scan, mentionTerms(pageList, scan, refs)).filter(m => m.blockUid === uid);
  assert.equal(mentions.length, 1);
  await writes.apply('merge', liveMerge(g.api, group));
  assert.equal(g.page('meeting notes'), undefined);
  await writes.apply('link', liveMentions(g.api, mentions));
  await writes.apply('broken', liveBrokenRefs(g.api, [{ uid, target: 'gonegone1' }]));
  assert.equal(g.text(uid), 'See [[Meeting Notes]] with [[Ana Lopez]] and');
  assert.deepEqual(liveMerge(g.api, group), []); // already done: nothing left
});

test('live fixes use the text as it is now, and leave gone blocks and restored targets alone', () => {
  const { g } = setup({ P: ['a ((gonegone1)) b'], Ana: [] });
  const uid = g.find('a ((gonegone1)) b');
  g.nodes.get(uid)!.string = 'rewritten ((gonegone1)) since';
  assert.deepEqual(liveBrokenRefs(g.api, [{ uid, target: 'gonegone1' }, { uid: 'nosuchblk', target: 'gonegone1' }]), [{ kind: 'update', uid, before: 'rewritten ((gonegone1)) since', after: 'rewritten since' }]);
  g.nodes.set('gonegone1', { uid: 'gonegone1', string: 'back', parent: g.page('P')!.uid, children: [] });
  assert.deepEqual(liveBrokenRefs(g.api, [{ uid, target: 'gonegone1' }]), []);
});

test('a variant that is still referenced is never deleted: nested titles, ignored pages', async () => {
  const { g, writes, pageList, refs } = setup({ Meetings: ['x'], Meeting: [], '[[Meeting]] notes': ['y'], 'roam/js': ['// [[Meeting]]'], P: ['[[Meetings]]', '#Meetings', '[[Meetings]] 3', '[[Meetings]] 4', '[[Meeting]] today', '[[[[Meeting]] notes]]'] });
  const [group] = duplicateGroups(pageList, refs);
  assert.deepEqual(group.variants.map(v => v.title), ['Meeting']);
  const nested = liveMerge(g.api, group, t => t.startsWith('roam/'));
  assert.deepEqual(nested.map(c => c.kind), ['update']);
  await writes.apply('merge', nested);
  assert.equal(g.text(g.find('[[Meetings]] today')), '[[Meetings]] today');
  assert.ok(g.page('Meeting'));
  assert.equal(g.text(g.find('// [[Meeting]]')), '// [[Meeting]]');
});

test('titles that end in a space are rewritten, and only then removed', async () => {
  const { g, writes, pageList, refs } = setup({ Meeting: ['x'], 'Meeting ': [], P: ['[[Meeting ]] and #[[Meeting ]] and [[Meeting]]', '[[Meeting]]'] });
  const [group] = duplicateGroups(pageList, refs);
  const target = { ...group, canonical: g.page('Meeting')!, variants: [g.page('Meeting ')!] };
  assert.equal(mergeChanges(target, g.blocks()).length, 2);
  await writes.apply('merge', liveMerge(g.api, target));
  assert.ok(g.find('[[Meeting]] and #Meeting and [[Meeting]]'));
  assert.equal(g.page('Meeting '), undefined);
});

test('a variant page that gets content between the preview and Apply stays', async () => {
  const { g, writes, pageList, refs } = setup({ Meetings: ['x'], Meeting: [], P: ['[[Meetings]]', '[[Meetings]] 2', '[[Meeting]]'] });
  const [group] = duplicateGroups(pageList, refs);
  const changes = liveMerge(g.api, group);
  assert.deepEqual(changes.map(c => c.kind), ['update', 'delete-page']);
  await g.api.data.block.create({ location: { 'parent-uid': g.page('Meeting')!.uid, order: 0 }, block: { string: 'new note' } });
  const rec = await writes.apply('merge', changes);
  assert.deepEqual(rec.skipped.map(c => c.kind), ['delete-page']);
  assert.ok(g.find('new note'));
});
