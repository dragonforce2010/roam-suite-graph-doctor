import assert from 'node:assert/strict';
import test from 'node:test';
import { duplicateGroups, healthScore, linkMentionChanges, mentionTerms, mergeChanges, referenceIndex, removeBlockRef, removeBrokenRefChanges, rewriteReferences, snippetParts, tagInventory, unlinkedMentions, variantKey } from '../packages/graph-doctor/src/model.ts';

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
  assert.equal(removeBlockRef('See the summary in ((dmG0ne0x1)) — that block was deleted', 'dmG0ne0x1'), 'See the summary in — that block was deleted');
  assert.equal(removeBlockRef('x ((dmG0ne0x1)), y', 'dmG0ne0x1'), 'x, y');
  assert.equal(removeBlockRef('`((dmG0ne0x1))` stays in code', 'dmG0ne0x1'), '`((dmG0ne0x1))` stays in code');
  assert.deepEqual(removeBrokenRefChanges([{ uid: 'b00000001', text: 'a ((g0Ne0x01x)) b ((g0Ne0x02x))', target: 'g0Ne0x01x' }, { uid: 'b00000001', text: 'a ((g0Ne0x01x)) b ((g0Ne0x02x))', target: 'g0Ne0x02x' }]),
    [{ kind: 'update', uid: 'b00000001', before: 'a ((g0Ne0x01x)) b ((g0Ne0x02x))', after: 'a b' }]);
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

test('unlinked mentions: plain-text titles and known aliases, never inside links, code, URLs or the page itself', async () => {
  const { mentionTerms, unlinkedMentions } = await import('../packages/graph-doctor/src/model.ts');
  const pages = [page('p00000001', 'Customer Interview'), page('p00000002', 'Zettelkasten'), page('p00000003', 'Go'), page('p00000004', 'December 1st, 2026')];
  const blocks = [
    { uid: 'b00000001', text: 'Plan the next customer interview with Mia', pageUid: 'x' },
    { uid: 'b00000002', text: 'Already linked [[Customer Interview]] and customer interview again', pageUid: 'x' },
    { uid: 'b00000003', text: 'My slip-box is growing; see `customer interview` and https://x.com/customer-interview', pageUid: 'x' },
    { uid: 'b00000004', text: 'Use the [slip-box]([[Zettelkasten]]) method', pageUid: 'x' },
    { uid: 'b00000005', text: 'customer interviews are great', pageUid: 'x' },
    { uid: 'b00000006', text: 'Customer Interview notes on its own page', pageUid: 'p00000001' },
    { uid: 'b00000007', text: 'Go go go', pageUid: 'x' },
  ];
  const terms = mentionTerms(pages, blocks, new Map([['p00000001', 3], ['p00000002', 1], ['p00000003', 9]]));
  assert.deepEqual([...terms.keys()].sort(), ['customer interview', 'slip-box', 'zettelkasten']);
  const found = unlinkedMentions(blocks, terms);
  assert.deepEqual(found.map(m => [m.blockUid, m.text, m.title]), [
    ['b00000001', 'customer interview', 'Customer Interview'],
    ['b00000003', 'slip-box', 'Zettelkasten'],
  ]);
});

test('linking mentions keeps the written text as an alias when it differs from the title', async () => {
  const { linkMentionChanges } = await import('../packages/graph-doctor/src/model.ts');
  const changes = linkMentionChanges([
    { blockUid: 'b00000001', before: 'Plan the customer interview and the Zettelkasten', start: 9, end: 27, text: 'customer interview', title: 'Customer Interview', pageUid: 'p1' },
    { blockUid: 'b00000001', before: 'Plan the customer interview and the Zettelkasten', start: 36, end: 48, text: 'Zettelkasten', title: 'Zettelkasten', pageUid: 'p2' },
  ]);
  assert.deepEqual(changes, [{ kind: 'update', uid: 'b00000001', before: 'Plan the customer interview and the Zettelkasten', after: 'Plan the [customer interview]([[Customer Interview]]) and the [[Zettelkasten]]' }]);
});

test('oversized and empty unreferenced pages are found; journals and protected pages are not', async () => {
  const { oversizedPages, emptyUnreferenced } = await import('../packages/graph-doctor/src/model.ts');
  const pages = [page('p00000001', 'Big'), page('p00000002', 'Lonely'), page('p00000003', 'December 1st, 2026'), page('p00000004', 'Used')];
  const blocks = Array.from({ length: 5 }, (_, i) => ({ uid: `b0000000${i}`, text: 'x'.repeat(10), pageUid: 'p00000001' }));
  assert.deepEqual(oversizedPages(pages, blocks, { blocks: 4, chars: 1000 }).map(p => [p.title, p.blocks]), [['Big', 5]]);
  assert.deepEqual(emptyUnreferenced(pages, blocks, new Map([['p00000004', 2]])).map(p => p.title), ['Lonely']);
});

test('spelling guard suggests the established page for a new variant', async () => {
  const { guardMatch } = await import('../packages/graph-doctor/src/model.ts');
  const pages = [page('p00000001', 'Meeting'), page('p00000002', 'meetings'), page('p00000003', 'Project')];
  assert.equal(guardMatch(page('p00000002', 'meetings'), pages, new Map([['p00000001', 7]]))?.title, 'Meeting');
  assert.equal(guardMatch(page('p00000009', 'Projects'), [...pages, page('p00000009', 'Projects')], new Map())?.title, 'Project');
  assert.equal(guardMatch(page('p00000003', 'Project'), pages, new Map()), null);
});

test('score history keeps one entry per day and the newest 120 days', async () => {
  const { pushHistory } = await import('../packages/graph-doctor/src/model.ts');
  const day = 86_400_000, t0 = Date.UTC(2026, 10, 1, 9);
  let h = pushHistory([], { at: t0, score: 80, certain: 10 });
  h = pushHistory(h, { at: t0 + 3_600_000, score: 85, certain: 6 });
  h = pushHistory(h, { at: t0 + day, score: 90, certain: 4 });
  assert.deepEqual(h.map(e => e.score), [85, 90]);
  for (let i = 2; i < 200; i++) h = pushHistory(h, { at: t0 + i * day, score: 90, certain: 4 });
  assert.equal(h.length, 120);
});

test('snippets render references as parts, never as raw markup (seen in Roam: rows showed ((uid)))', async () => {
  const { snippetParts } = await import('../packages/graph-doctor/src/model.ts');
  assert.deepEqual(snippetParts('See the summary in ((dmG0ne0x1)) — **today** with [[Mia]] #design', 'dmG0ne0x1'), [
    { kind: 'text', text: 'See the summary in ' }, { kind: 'broken', text: 'dmG0ne0x1' }, { kind: 'text', text: ' — ' }, { kind: 'bold', text: 'today' },
    { kind: 'text', text: ' with ' }, { kind: 'page', text: 'Mia' }, { kind: 'text', text: ' ' }, { kind: 'tag', text: 'design' },
  ]);
  assert.deepEqual(snippetParts('Health [[[TEST] Empty]]'), [{ kind: 'text', text: 'Health ' }, { kind: 'page', text: '[TEST] Empty' }]);
  assert.deepEqual(snippetParts('{{[[TODO]]}} ship ((abcdefghi))'), [{ kind: 'task', text: 'TODO' }, { kind: 'text', text: ' ship ' }, { kind: 'block', text: 'abcdefghi' }]);
});

test('mention terms skip attribute names, tag-only pages, symbols and namespace or hyphen fragments (seen in Roam: noisy list)', async () => {
  const { mentionTerms, unlinkedMentions } = await import('../packages/graph-doctor/src/model.ts');
  const pages = [page('p00000001', 'Type'), page('p00000002', 'feedback'), page('p00000003', '972:'), page('p00000004', 'Demo'), page('p00000005', 'Nimbus'), page('p00000006', 'Design'), page('p00000007', 'roadmap')];
  const blocks = [
    { uid: 'b00000001', text: 'Type:: [[Demo]] #feedback [[972:]] [[Nimbus]] [[Design]] [[roadmap]]', pageUid: 'x' },
    { uid: 'b00000009', text: 'the roadmap slipped', pageUid: 'x' },
    { uid: 'b00000002', text: 'Type here to test; more feedback; demo-focus-21 and a demo; see Atlas/Design', pageUid: 'x' },
    { uid: 'b00000003', text: 'Project Nimbus is our side project. The Demo went well.', pageUid: 'x' },
  ];
  const refs = new Map(pages.map(p => [p.uid, 2]));
  const terms = mentionTerms(pages, blocks, refs);
  assert.deepEqual([...terms.values()].map(t => t.title).sort(), ['Demo', 'Design', 'Nimbus']);
  assert.deepEqual(unlinkedMentions(blocks, terms).map(m => [m.blockUid, m.text]), [['b00000003', 'Nimbus'], ['b00000003', 'Demo']]);
});

test('mention quotes read as prose, not markup', async () => {
  const { readable } = await import('../packages/graph-doctor/src/model.ts');
  assert.equal(readable('{{[[DONE]]}} Reply to [[Mia]] about **beta** #engineering ((abcdefghi))'), '☑ Reply to Mia about beta #engineering ↗');
  assert.equal(readable('Open the **'), 'Open the ');
});

// Review of Depot PR #1606: text damaged by rewrites.
test('removing a broken reference changes only the spaces next to it', () => {
  const code = 'Run ((g0neG0ne1)) this:\n```js\nif (x) {\n    y();  // two  spaces\n}\n```\n  - indented';
  assert.equal(removeBlockRef(code, 'g0neG0ne1'), code.replace('((g0neG0ne1)) ', ''));
  assert.equal(removeBlockRef('a ((g0neG0ne1)), b', 'g0neG0ne1'), 'a, b');
  assert.equal(removeBlockRef('  ((g0neG0ne1)) a\n((g0neG0ne1))\nb ((g0neG0ne1))', 'g0neG0ne1'), '  a\n\nb');
  assert.equal(removeBlockRef('x ((g0neG0ne1)) ((g0neG0ne1)) y', 'g0neG0ne1'), 'x y');
});

test('titles with $ survive a rewrite as attribute, alias, link and tag', () => {
  assert.equal(rewriteReferences('$100 Startup:: [x]([[$100 Startup]]) [[$100 Startup]] #[[$100 Startup]]', '$100 Startup', "$100 $& $' Startups"), "$100 $& $' Startups:: [x]([[$100 $& $' Startups]]) [[$100 $& $' Startups]] #[[$100 $& $' Startups]]");
});

test('mentions inside $$math$$ are not offered', async () => {
  const { mentionTerms, unlinkedMentions } = await import('../packages/graph-doctor/src/model.ts');
  const pages = [{ uid: 'p1', title: 'Beta Decay' }];
  const blocks = [{ uid: 'b1', text: '[[Beta Decay]]' }, { uid: 'b2', text: '$$\\text{Beta Decay} = x$$' }, { uid: 'b3', text: 'about Beta Decay' }];
  assert.deepEqual(unlinkedMentions(blocks, mentionTerms(pages, blocks, new Map([['p1', 1]]))).map(m => m.blockUid), ['b3']);
});

// Second review of Depot PR #1606.
const linkable = (texts: string[], titles: string[]) => {
  const pages = titles.map((title, i) => page(`p0000000${i}`, title));
  const blocks = [{ uid: 'links', text: titles.map(t => `[[${t}]]`).join(' '), pageUid: 'x' }, ...texts.map((text, i) => ({ uid: `t${i}`, text, pageUid: 'x' }))];
  return linkMentionChanges(unlinkedMentions(blocks, mentionTerms(pages, blocks, new Map(pages.map(p => [p.uid, 1])))));
};
const linkedText = (text: string, titles: string[]) => { const [c] = linkable([text], titles); return c?.kind === 'update' ? c.after : text; };

test('overlapping titles: only the longest is linked, and a separate short one still is', () => {
  const titles = ['Project Nimbus', 'Project Nimbus Launch'];
  assert.equal(linkedText('Prep for Project Nimbus Launch on Friday', titles), 'Prep for [[Project Nimbus Launch]] on Friday');
  assert.equal(linkedText('Project Nimbus Launch is part of Project Nimbus', titles), '[[Project Nimbus Launch]] is part of [[Project Nimbus]]');
  assert.equal(linkedText('Ana Lopez Garcia Trust', ['Ana Lopez Garcia', 'Lopez Garcia Trust']), 'Ana [[Lopez Garcia Trust]]');
  // The words belong to the longer title even when that one is already linked here.
  assert.equal(linkedText('[[Project Nimbus Launch]]: Project Nimbus Launch is on', titles), '[[Project Nimbus Launch]]: Project Nimbus Launch is on');
});

test('mentions that overlap are never written over each other', () => {
  const before = 'Prep for Project Nimbus Launch on Friday', at = { blockUid: 'b1', before, start: 9, pageUid: 'p' };
  assert.deepEqual(linkMentionChanges([{ ...at, end: 23, text: 'Project Nimbus', title: 'Project Nimbus' }, { ...at, end: 30, text: 'Project Nimbus Launch', title: 'Project Nimbus Launch' }]),
    [{ kind: 'update', uid: 'b1', before, after: 'Prep for [[Project Nimbus Launch]] on Friday' }]);
});

test('mentions inside queries, components and code are left alone', () => {
  for (const text of [
    ':q [:find ?b :where [?b :block/string "Ana Lopez"]]', ':hiccup [:div "Ana Lopez"]',
    '{{[[query]]: {and: {search: Ana Lopez} [[x]]}}}', '{{[[query]]: {or: {and: [[x]] {not: [[y]]}} {search: Ana Lopez}}}}', '{{[[query]]: {and: Ana Lopez',
    '😀😀😀😀😀😀😀😀😀😀 see `Ana Lopez`', '👩‍💻 `x` and `Ana Lopez`', '```js\nconst a = "Ana Lopez"```', 'Run ```js\nAna Lopez``` now', '```js\na```\n```js\nAna Lopez\n```', '`two\nAna Lopez lines`',
  ]) assert.deepEqual(linkable([text], ['Ana Lopez']), [], text);
  assert.equal(linkedText('😀 {{[[TODO]]}} call Ana Lopez, `code`', ['Ana Lopez']), '😀 {{[[TODO]]}} call [[Ana Lopez]], `code`');
  assert.equal(linkedText('{{[[query]]: {and: [[x]]}}} for Ana Lopez', ['Ana Lopez']), '{{[[query]]: {and: [[x]]}}} for [[Ana Lopez]]');
});

test('letters that grow in lower case do not shift the link', () => {
  assert.equal(linkedText('İİİ met Ana Lopez today', ['Ana Lopez']), 'İİİ met [[Ana Lopez]] today');
  assert.equal(linkedText('in İzmir Plan today', ['İzmir Plan']), 'in [[İzmir Plan]] today');
});

test('removing a reference that fills an embed removes the embed', () => {
  const uid = 'g0neG0ne1';
  assert.equal(removeBlockRef(`See {{[[embed]]: ((${uid}))}} below`, uid), 'See below');
  assert.equal(removeBlockRef(`{{embed: ((${uid})) }}`, uid), '');
  assert.equal(removeBlockRef(`{{[[embed-path]]: ((${uid}))}}, then ((${uid}))`, uid), ', then');
  assert.equal(removeBlockRef(`{{[[query]]: {and: [[x]] ((${uid}))}}}`, uid), '{{[[query]]: {and: [[x]] }}}');
  assert.equal(removeBlockRef('{{[[embed]]: ((abcD3fghi))}}', uid), '{{[[embed]]: ((abcD3fghi))}}');
});

// Third review of Depot PR #1606 (follow-up release).
test('a title inside an attribute name is not offered, whatever the number of words', () => {
  for (const text of ['Project Nimbus Status:: active', 'Re: Project Nimbus Status:: active', 'see Project Nimbus Status::active', '{{[[TODO]]}} Project Nimbus Status:: active', '**Project Nimbus Status**:: active']) assert.deepEqual(linkable([text], ['Project Nimbus']), [], text);
  assert.equal(linkedText('Status:: waiting for Project Nimbus', ['Project Nimbus']), 'Status:: waiting for [[Project Nimbus]]');
  assert.equal(linkedText('Project Nimbus uses `std::vector`', ['Project Nimbus']), '[[Project Nimbus]] uses `std::vector`');
});

test('SmartBlocks commands are left alone', () => {
  for (const text of ['<%SET:name,Ana Lopez%>', '<% INPUT:Who?%%Ana Lopez %>', '<%IF:<%GET:x%>=Ana Lopez%>', '<%J:\nreturn "Ana Lopez"%>', '<%SET:name,Ana Lopez']) assert.deepEqual(linkable([text], ['Ana Lopez']), [], text);
  assert.equal(linkedText('<%DATE:today%> with Ana Lopez', ['Ana Lopez']), '<%DATE:today%> with [[Ana Lopez]]');
});

test('tags with punctuation are written in brackets and longer tags are not touched', () => {
  assert.equal(rewriteReferences('#nodejs and #node.js', 'nodejs', 'Node.js'), '#[[Node.js]] and #node.js');
  assert.equal(rewriteReferences('#node and #node.js, #node/x', 'node', 'Node'), '#Node and #node.js, #node/x');
  assert.equal(rewriteReferences('#node.js, #[[node.js]]', 'node.js', 'Node'), '#Node, #Node');
  assert.equal(rewriteReferences('#[[node]]js and #[[node]].', 'node', 'Node'), '#[[Node]]js and #[[Node]].'); // `#Nodejs` would be another tag
  assert.equal(rewriteReferences('#a-b #c_d #日本', 'c_d', 'C_D'), '#a-b #C_D #日本');
  assert.deepEqual(snippetParts('see #Node.js now').map(p => p.text), ['see ', 'Node.js', ' now']);
});

test('the reference index finds every block a merge changes, without going through all blocks per group', () => {
  const pages = [page('p00000001', 'Meeting'), page('p00000002', 'meetings'), page('p00000003', 'Empty'), page('p00000004', 'empty')];
  const texts = ['[[meetings]]', '#meetings', '#[[meetings]]', '[x]([[meetings]])', 'meetings:: y', 'a\n  meetings:: z', '[[[[meetings]] notes]]', '`[[meetings]]`', 'meetings', '[[Meeting]]', '[[empty]] `[[`'];
  const blocks = texts.map((text, i) => ({ uid: `b${i}`, text, pageUid: i === 8 ? 'p00000002' : 'x' }));
  const index = referenceIndex(blocks);
  const groups = duplicateGroups(pages, new Map([['p00000001', 9], ['p00000003', 9]]));
  for (const g of groups) assert.deepEqual(mergeChanges(g, index(g)), mergeChanges(g, blocks), g.key);
  assert.ok(index(groups.find(g => g.canonical.title === 'Empty')!).length <= 2);
});
