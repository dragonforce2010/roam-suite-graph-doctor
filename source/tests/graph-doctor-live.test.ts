import test from 'node:test';
import assert from 'node:assert/strict';
import { createWrites } from '../packages/core/src/v2/writes.ts';
import type { ChangeRecord } from '../packages/core/src/v2/model.ts';
import { createdPages, leftContent, liveBrokenRefs, liveMentions, liveMerge } from '../packages/graph-doctor/src/live.ts';
import { dropIgnored, ignoreKey } from '../packages/graph-doctor/src/ignore.ts';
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
  const start = 'See [[meeting notes]] with Ana Lopez and ((g0neG0ne1))';
  const { g, writes, pageList, refs } = setup({ 'Meeting Notes': ['x'], 'meeting notes': [], 'Ana Lopez': ['bio'], P: [start, '[[Meeting Notes]]', '[[Meeting Notes]] again', '[[Ana Lopez]]'] });
  const uid = g.find(start), scan = g.blocks();
  const [group] = duplicateGroups(pageList, refs);
  const mentions = unlinkedMentions(scan, mentionTerms(pageList, scan, refs)).filter(m => m.blockUid === uid);
  assert.equal(mentions.length, 1);
  await writes.apply('merge', liveMerge(g.api, group));
  assert.equal(g.page('meeting notes'), undefined);
  await writes.apply('link', liveMentions(g.api, mentions));
  await writes.apply('broken', liveBrokenRefs(g.api, [{ uid, target: 'g0neG0ne1' }]));
  assert.equal(g.text(uid), 'See [[Meeting Notes]] with [[Ana Lopez]] and');
  assert.deepEqual(liveMerge(g.api, group), []); // already done: nothing left
});

test('live fixes use the text as it is now, and leave gone blocks and restored targets alone', () => {
  const { g } = setup({ P: ['a ((g0neG0ne1)) b'], Ana: [] });
  const uid = g.find('a ((g0neG0ne1)) b');
  g.nodes.get(uid)!.string = 'rewritten ((g0neG0ne1)) since';
  assert.deepEqual(liveBrokenRefs(g.api, [{ uid, target: 'g0neG0ne1' }, { uid: 'nosuchblk', target: 'g0neG0ne1' }]), [{ kind: 'update', uid, before: 'rewritten ((g0neG0ne1)) since', after: 'rewritten since' }]);
  g.nodes.set('g0neG0ne1', { uid: 'g0neG0ne1', string: 'back', parent: g.page('P')!.uid, children: [] });
  assert.deepEqual(liveBrokenRefs(g.api, [{ uid, target: 'g0neG0ne1' }]), []);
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

// Second review of Depot PR #1606.
test('a merge names the variants whose own content stays behind', () => {
  const { g, pageList, refs } = setup({ Meetings: ['x'], Meeting: ['own notes'], MEETING: ['unused, but has notes'], meeting: [], P: ['[[Meetings]]', '[[Meetings]] 2', '[[Meeting]]', '[[meeting]]'] });
  const [group] = duplicateGroups(pageList, refs);
  assert.deepEqual(leftContent(g.api, group), ['Meeting']);
  assert.deepEqual(liveMerge(g.api, group).map(c => c.kind), ['update', 'update', 'delete-page']);
});

test('a block edited after the scan is searched with every title, so a longer one still wins', () => {
  const { g, pageList, refs } = setup({ 'Project Nimbus': ['a'], 'Project Nimbus Launch': ['b'], P: ['[[Project Nimbus]] [[Project Nimbus Launch]]', 'about Project Nimbus'] });
  const scan = g.blocks(), terms = mentionTerms(pageList, scan, refs), list = unlinkedMentions(scan, terms);
  assert.deepEqual(list.map(m => m.title), ['Project Nimbus']);
  const block = g.nodes.get(g.find('about Project Nimbus'))!;
  block.string = 'Project Nimbus Launch, part of Project Nimbus';
  assert.deepEqual(liveMentions(g.api, list, terms).map(c => c.kind === 'update' && c.after), ['Project Nimbus Launch, part of [[Project Nimbus]]']);
  block.string = 'Project Nimbus Launch';
  assert.deepEqual(liveMentions(g.api, list, terms), []);
});

test('ignoring an item updates the finished scan without another read', () => {
  const finding = { kind: 'invalid-block-reference' as const, uid: 'b1', sourceUid: 'b1', title: '((g0neG0ne1))', target: 'g0neG0ne1', references: 1 };
  const orphan = { kind: 'orphan-candidate' as const, uid: 'p9', title: 'Alone', references: 0 };
  const group = { key: 'design', canonical: { uid: 'p1', title: 'design' }, variants: [{ uid: 'p2', title: 'Design' }], references: {} };
  const mention = { blockUid: 'b2', before: 'Ana Lopez', start: 0, end: 9, text: 'Ana Lopez', title: 'Ana Lopez', pageUid: 'p3' };
  const all = dropIgnored({
    data: { pages: [], blocks: [], refCount: new Map(), loadedMs: 0 }, terms: new Map(), findings: [finding, orphan], duplicates: [group], mentions: [mention],
    tags: [{ title: 'Design', uid: 'p2', uses: 1, variantOf: 'design' }], oversized: [{ uid: 'p4', title: 'Big', blocks: 500, chars: 1 }], emptyPages: [{ uid: 'p5', title: 'Empty' }],
    score: 0, certain: 0, review: 0, scannedPages: 10, scannedBlocks: 20, ms: 1,
  }, new Set());
  assert.deepEqual([all.certain, all.review, all.score], [2, 4, 71]);
  const some = dropIgnored(all, new Set([ignoreKey.dup(group), ignoreKey.mention(mention), ignoreKey.page('p9'), ignoreKey.page('p4')]));
  assert.deepEqual([some.certain, some.review, some.score, some.duplicates.length, some.mentions.length, some.oversized.length], [1, 1, 83, 0, 0, 0]);
  assert.equal(some.tags[0].variantOf, undefined);
  const none = dropIgnored(some, new Set([ignoreKey.finding(finding), ignoreKey.page('p5')]));
  assert.deepEqual([none.certain, none.review, none.score], [0, 0, 100]);
});

test('the spelling guard looks only at pages that the edited blocks link to, or that are open', async () => {
  const { g } = setup({ Old: ['x'], P: ['[[Old]] and [[Fresh]] and #tag'], Fresh: [], tag: [], Elsewhere: [] });
  const at = (title: string, time: number) => { g.nodes.get(g.page(title)!.uid)!.time = time; };
  at('Old', 10); at('Fresh', 100); at('tag', 100); at('Elsewhere', 100); at('P', 10);
  const uid = g.find('[[Old]] and [[Fresh]] and #tag');
  assert.deepEqual(createdPages(g.api, [uid, 'nosuchblk'], 50).map(p => p.title).sort(), ['Fresh', 'tag']);
  assert.deepEqual(createdPages(g.api, [g.page('Elsewhere')!.uid, g.page('P')!.uid], 50).map(p => p.title), ['Elsewhere']);
});
