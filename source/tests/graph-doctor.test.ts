import assert from 'node:assert/strict';
import test from 'node:test';
import { duplicateGroups, healthScore, mergeChanges, removeBlockRef, removeBrokenRefChanges, rewriteReferences, tagInventory, variantKey } from '../packages/graph-doctor/src/model.ts';

const page = (uid: string, title: string) => ({ uid, title });

test('variant keys fold case, spacing, width and plural endings', () => {
  assert.equal(variantKey('Meetings '), variantKey('meeting'));
  assert.equal(variantKey('ＭＥＥＴＩＮＧ'), 'meeting');
  assert.equal(variantKey('Project  Ideas'), variantKey('project idea'));
  assert.equal(variantKey('Boxes'), 'box');
  assert.equal(variantKey('Stories'), 'story');
  assert.notEqual(variantKey('Class'), variantKey('Clas'));
  assert.equal(variantKey('Status'), 'statu', 'short words are folded too; groups still require two real pages');
});

test('duplicate groups keep the most referenced spelling and skip journals and Roam pages', () => {
  const pages = [page('p00000001', 'Meeting'), page('p00000002', 'meetings'), page('p00000003', 'MEETING'), page('p00000004', 'December 1st, 2026'), page('p00000005', 'TODO'), page('p00000006', 'todos')];
  const refs = new Map([['p00000002', 9], ['p00000001', 3]]);
  const groups = duplicateGroups(pages, refs);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].canonical.title, 'meetings');
  assert.deepEqual(groups[0].variants.map(p => p.title).sort(), ['MEETING', 'Meeting']);
});

test('rewriting keeps each reference form and leaves code untouched', () => {
  const text = 'see [[Meeting]], #Meeting and #[[Meeting]] or [notes]([[Meeting]]) `[[Meeting]]`\nMeeting:: weekly';
  assert.equal(rewriteReferences(text, 'Meeting', 'meetings'), 'see [[meetings]], #meetings and #meetings or [notes]([[meetings]]) `[[Meeting]]`\nmeetings:: weekly');
  assert.equal(rewriteReferences('#Meeting', 'Meeting', 'Team meeting'), '#[[Team meeting]]');
  assert.equal(rewriteReferences('[[Meeting notes]] #Meetingroom', 'Meeting', 'meetings'), '[[Meeting notes]] #Meetingroom');
});

test('merge builds one update per referencing block, previewable and reversible', () => {
  const blocks = [
    { uid: 'b00000001', text: 'a [[Meeting]] b #MEETING', pageUid: 'x' },
    { uid: 'b00000002', text: 'nothing here', pageUid: 'x' },
    { uid: 'b00000003', text: '`[[Meeting]]` in code only', pageUid: 'x' },
  ];
  const [group] = duplicateGroups([page('p00000001', 'Meeting'), page('p00000002', 'meetings'), page('p00000003', 'MEETING')], new Map([['p00000002', 5]]));
  assert.deepEqual(mergeChanges(group, blocks), [
    { kind: 'update', uid: 'b00000001', before: 'a [[Meeting]] b #MEETING', after: 'a [[meetings]] b #meetings' },
    { kind: 'delete-page', uid: 'p00000001', title: 'Meeting' }, { kind: 'delete-page', uid: 'p00000003', title: 'MEETING' },
  ]);
  // A variant with its own content is kept: only its references move.
  const withContent = [...blocks, { uid: 'b00000009', text: 'own notes', pageUid: 'p00000001' }];
  assert.ok(!mergeChanges(group, withContent).some(c => c.kind === 'delete-page' && c.uid === 'p00000001'));
});

test('broken block refs are removed without leaving stray spaces', () => {
  assert.equal(removeBlockRef('See the summary in ((dmgone001)) — that block was deleted', 'dmgone001'), 'See the summary in — that block was deleted');
  assert.equal(removeBlockRef('x ((dmgone001)), y', 'dmgone001'), 'x, y');
  assert.equal(removeBlockRef('`((dmgone001))` stays in code', 'dmgone001'), '`((dmgone001))` stays in code');
  assert.deepEqual(removeBrokenRefChanges([{ uid: 'b00000001', text: 'a ((gone00001)) b ((gone00002))', target: 'gone00001' }, { uid: 'b00000001', text: 'a ((gone00001)) b ((gone00002))', target: 'gone00002' }]),
    [{ kind: 'update', uid: 'b00000001', before: 'a ((gone00001)) b ((gone00002))', after: 'a b' }]);
});

test('health score counts only certain problems', () => {
  const report = { scannedPages: 100, scannedBlocks: 500, excludedPages: 0, generatedAt: '', findings: [
    { kind: 'invalid-block-reference' as const, uid: 'a', title: '', references: 1 },
    { kind: 'empty-referenced-page' as const, uid: 'b', title: '', references: 1 },
    { kind: 'orphan-candidate' as const, uid: 'c', title: '', references: 0 },
  ] };
  const clean = healthScore({ ...report, findings: report.findings.slice(1) }, []);
  assert.equal(clean.score, 100);
  assert.equal(clean.review, 2);
  const one = healthScore(report, []);
  assert.equal(one.certain, 1);
  assert.ok(one.score < 100 && one.score >= 97);
});

test('tag inventory counts #tag uses and flags spelling variants', () => {
  const pages = [page('p00000001', 'design'), page('p00000002', 'Design'), page('p00000003', 'TODO')];
  const blocks = [{ uid: 'b1xxxxxxx', text: '#design #design #Design {{[[TODO]]}}', pageUid: 'x' }, { uid: 'b2xxxxxxx', text: '#design', pageUid: 'x' }];
  const dups = duplicateGroups(pages, new Map([['p00000001', 3]]));
  assert.deepEqual(tagInventory(blocks, pages, dups).map(t => [t.title, t.uses, t.variantOf ?? null]), [['design', 2], ['Design', 1, 'design']].map(([a, b, c]) => [a, b, c ?? null]));
});
