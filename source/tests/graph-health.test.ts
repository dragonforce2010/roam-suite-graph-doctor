import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeGraph, scanGraph, defaultOptions, excluded, isJournal } from '../packages/graph-health/src/analyze.ts';
const pages = [{ uid: 'page00001', title: 'Source' }, { uid: 'page00002', title: 'Empty' }, { uid: 'page00003', title: 'Island' }, { uid: 'page00004', title: 'December 1st, 2026' }, { uid: 'page00005', title: 'namespace' }, { uid: 'page00006', title: 'namespace/child' }, { uid: 'page00007', title: 'roam/js' }];
const blocks = [{ uid: 'block0001', text: '[[Empty]] [[Empty]] ((m1Ssing01)) `((missing02))` [[absent]]', pageUid: 'page00001' }, { uid: 'block0002', text: 'content', pageUid: 'page00003' }, { uid: 'block0003', text: '((missing03))', pageUid: 'page00007' }];

test('health finds missing targets and empty referenced pages without treating candidates as proven errors', () => {
  const report = analyzeGraph(pages, blocks);
  assert.equal(report.scannedPages, 7); assert.equal(report.scannedBlocks, 3); assert.equal(report.excludedPages, 2);
  assert.deepEqual(report.findings.filter(item => item.kind === 'invalid-block-reference').map(item => item.target), ['m1Ssing01']);
  assert.deepEqual(report.findings.filter(item => item.kind === 'missing-page-reference').map(item => item.target), ['absent']);
  assert.deepEqual(report.findings.filter(item => item.kind === 'empty-referenced-page').map(item => [item.title, item.references]), [['Empty', 1]]);
  assert.deepEqual(report.findings.filter(item => item.kind === 'orphan-candidate').map(item => item.title), ['Island', 'namespace/child']);
});
test('hashtag and direct block references both connect pages; self references do not connect an island', () => {
  const report = analyzeGraph([{ uid: 'p1', title: 'First' }, { uid: 'p2', title: 'Second' }], [{ uid: 'block0001', text: '((block0002))', pageUid: 'p1' }, { uid: 'block0002', text: '#Second', pageUid: 'p2' }]);
  assert.equal(report.findings.filter(item => item.kind === 'orphan-candidate').length, 0);
  const self = analyzeGraph([{ uid: 'p2', title: 'Second' }], [{ uid: 'block0002', text: '#Second', pageUid: 'p2' }]);
  assert.equal(self.findings[0].kind, 'orphan-candidate');
});
test('exclusions use exact case-preserving names and opt-in prefixes', () => {
  assert.equal(excluded('foo/bar', ['foo']), false); assert.equal(excluded('foo/bar', ['foo/*']), true); assert.equal(excluded('Foo', ['foo']), false);
  assert.equal(isJournal('December 1st, 2026'), true); assert.equal(isJournal('2026-12-01'), true); assert.equal(isJournal('Meeting 2026-12-01'), false);
  assert.equal(analyzeGraph(pages, blocks, { ...defaultOptions, includeOrphans: false }).findings.some(item => item.kind === 'orphan-candidate'), false);
});
test('async scan matches sync scan and supports cancellation without partial-success results', async () => {
  const report = await scanGraph(pages, blocks, defaultOptions, new AbortController().signal, () => {});
  assert.deepEqual(report.findings, analyzeGraph(pages, blocks).findings);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(scanGraph(pages, blocks, defaultOptions, controller.signal, () => {}), { name: 'AbortError' });
});
test('a page referenced only from an excluded journal is not an orphan',()=>{
  const report=analyzeGraph([{uid:'journal01',title:'December 1st, 2026'},{uid:'topic0001',title:'Topic'}],[{uid:'block0001',pageUid:'journal01',text:'[[Topic]] ((m1Ssing01))'}]);
  assert.equal(report.findings.some(f=>f.kind==='orphan-candidate' && f.uid==='topic0001'),false);
  assert.equal(report.findings.some(f=>f.kind==='invalid-block-reference'),false);
  assert.equal(report.findings.find(f=>f.kind==='empty-referenced-page')?.references,1);
});

// Regression: a live scan listed Roam's own pages (TODO, DONE, embed, table, Anonymous) and
// attribute pages used only as `scheduled::` as empty/orphan candidates.
test('built-in Roam pages are ignored and attribute usage counts as an inbound link', () => {
  const pages = [
    { uid: 'home00001', title: 'Home' }, { uid: 'todo00001', title: 'TODO' }, { uid: 'anon00001', title: 'Anonymous' },
    { uid: 'sched0001', title: 'scheduled' },
  ];
  const blocks = [
    { uid: 'blk000001', text: '{{[[TODO]]}} task [[Home]]', pageUid: 'home00001' },
    { uid: 'blk000002', text: 'scheduled:: 2026-12-01', pageUid: 'home00001' },
  ];
  const report = analyzeGraph(pages as never, blocks as never, { exclusions: [], ignoreJournals: true, includeOrphans: true });
  const titles = report.findings.map(f => f.title);
  assert.ok(!titles.includes('TODO') && !titles.includes('Anonymous'), titles.join(','));
  assert.ok(!report.findings.some(f => f.title === 'scheduled' && f.kind === 'orphan-candidate'));
  assert.ok(!report.findings.some(f => f.title === 'scheduled'), 'attribute pages are normally empty and are not findings');
});

// (seen in Roam) every #tag page (no content by design) was reported as an "empty referenced page", burying real findings.
test('pages used only as #tags are labels, not empty referenced pages', () => {
  const report = analyzeGraph(
    [{ uid: 'page00001', title: 'Notes' }, { uid: 'page00002', title: 'feedback' }, { uid: 'page00003', title: 'Retro Ideas' }, { uid: 'page00004', title: 'mixed' }],
    [{ uid: 'block0001', text: 'Dark mode #feedback, see [[Retro Ideas]] and #mixed', pageUid: 'page00001' }, { uid: 'block0002', text: 'also [[mixed]]', pageUid: 'page00001' }]);
  assert.deepEqual(report.findings.filter(item => item.kind === 'empty-referenced-page').map(item => item.title).sort(), ['Retro Ideas', 'mixed']);
});

// Review of Depot PR #1606.
test('nine-letter words in double parentheses are not broken references; roam/* pages are never reported', () => {
  const pages = [{ uid: 'p1', title: 'P' }, { uid: 'p2', title: 'roam/render' }];
  const blocks = [{ uid: 'b1', text: '((important)) ((Important)) ((g0neG0ne1))', pageUid: 'p1' }, { uid: 'b2', text: '((g0neG0ne2))', pageUid: 'p2' }];
  assert.deepEqual(analyzeGraph(pages, blocks).findings.filter(f => f.kind === 'invalid-block-reference').map(f => f.target), ['g0neG0ne1']);
});

test('ordinary words and numbers in double parentheses are not broken references', () => {
  const prose = ['follow-up', 'long-term', '2024-2025', 'important', 'Follow-Up', 'READ-ONLY', 'end_users', 'chapter10', 'Section-2', '2nd-draft', '555-01234'];
  const uids = ['g0neG0ne1', 'xK3_dQ-9a', 'aB-cD3eFg', '-Nq7XbT2z', 'r7sampLx1'];
  const blocks = [...prose, ...uids].map((ref, i) => ({ uid: `b${i}`, text: `see ((${ref}))`, pageUid: 'p1' }));
  assert.deepEqual(analyzeGraph([{ uid: 'p1', title: 'P' }], blocks).findings.filter(f => f.kind === 'invalid-block-reference').map(f => f.target), uids);
});
