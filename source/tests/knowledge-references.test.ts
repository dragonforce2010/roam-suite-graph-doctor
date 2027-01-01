import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTagIndex, extractReferences, indexTags, plainReferenceText } from '../packages/knowledge/src/references.ts';

test('tags preserve syntax, case, Unicode and nested page titles', () => {
  const refs = extractReferences('😀 #Tag #[[中文 标签]] [[Page [[nested]] title]] #Tag #tag');
  assert.deepEqual(refs.map(({ kind, value }) => [kind, value]), [['tag', 'Tag'], ['tag', '中文 标签'], ['page', 'Page [[nested]] title'], ['tag', 'Tag'], ['tag', 'tag']]);
  assert.equal(refs[0].start, 3);
});
test('code, escaped hashtags and link URLs do not become tags or refs', () => {
  const text = '\\#escaped `#inline [[code]]` [label](https://x.test/#anchor)\n```js\n#fenced ((missing01))\n```\n#real ((block0001))';
  assert.deepEqual(extractReferences(text).map(ref => [ref.kind, ref.value]), [['tag', 'real'], ['block', 'block0001']]);
});
test('plain wiki links do not enter tag statistics; repeated occurrence counts are separate', () => {
  const blocks = [{ uid: 'block0001', text: '#tag #tag [[tag]]' }, { uid: 'block0002', text: '#[[two words]] #tag' }, { uid: 'block0003', text: '[[Only page]]' }];
  const index = buildTagIndex(blocks, [{ uid: 'page00001', title: 'tag' }]);
  assert.deepEqual(index.map(({ title, count, occurrences }) => ({ title, count, occurrences })), [{ title: 'tag', count: 2, occurrences: 3 }, { title: 'two words', count: 1, occurrences: 1 }]);
  assert.equal(index[0].pageUid, 'page00001');
});
test('block reference expansion terminates on cycles and retains unresolved IDs', () => {
  const blocks = new Map([['block0001', { uid: 'block0001', text: 'first ((block0002))' }], ['block0002', { uid: 'block0002', text: 'second ((block0001))' }]]);
  assert.equal(plainReferenceText('((block0001)) ((missing01))', blocks), 'first second ((block0001)) ((missing01))');
});
test('chunked index is equivalent and cancellable', async () => {
  const blocks = Array.from({ length: 900 }, (_, index) => ({ uid: String(index), text: index % 2 ? '#tag' : '#other #tag' }));
  const controller = new AbortController();
  const result = await indexTags(blocks, [], controller.signal, () => {});
  assert.deepEqual(result, buildTagIndex(blocks, []));
  const cancel = new AbortController(); cancel.abort();
  await assert.rejects(indexTags(blocks, [], cancel.signal, () => {}), { name: 'AbortError' });
});

// (seen in Roam) PDF preview printed `{{[[TODO]]}}` as the literal text "{{TODO}}" instead of a checkbox.
test('task markers are recognised as checkboxes, not page references', async () => {
  const { taskMarker } = await import('../packages/knowledge/src/references.ts');
  assert.deepEqual(taskMarker('{{[[TODO]]}} Ship it'), { done: false, length: 12 });
  assert.deepEqual(taskMarker('{{[[DONE]]}} Shipped'), { done: true, length: 12 });
  assert.deepEqual(taskMarker('{{TODO}} legacy'), { done: false, length: 8 });
  assert.equal(taskMarker('see {{[[TODO]]}}'), null);
  assert.equal(taskMarker('[[TODO]] page link'), null);
});

// Third review of Depot PR #1606: `#node.js` was read as `#node`. Checked in Roam against `:block/refs`.
test('a bare tag ends where Roam ends it', () => {
  const tags = (text: string) => extractReferences(text).filter(r => r.kind === 'tag').map(r => r.value);
  for (const title of ['node.js', 'node.', "node's", 'node’s', 'node/x', 'node:x', 'node\\x', 'node@x', 'node*x', 'node**', 'node__', 'node-x', 'nodeé', 'node日', 'node①', 'node::', '.node', '/node', '-node', '123node']) assert.deepEqual(tags(`see #${title} end`), [title], title);
  for (const after of [',x', ';x', '!', '?', '"x', '`x', '(x', ')x', '[x', '{x', '<x', '|x', '&x', '=x', '+x', '^^', '~x', '$x', '%x', '，x', '。', '：x', '“x', '…', '—x', '🎉']) assert.deepEqual(tags(`see #node${after}`), ['node'], after);
  for (const before of ['a', '.', '-', '/', '*', '^', '_', '>', '=', '，', '。', '（', '日', '|', '+', '#']) assert.deepEqual(tags(`w ${before}#node end`), ['node'], before);
  assert.deepEqual(tags('#a/#b and a#[[c d]]e'), ['a/', 'b', 'c d']);
  for (const text of ['https://a.example/p#node', 'www.a.example/#node', 'see https://a.example/#/node x', '$$x#node$$', '`#node`', '#🎉node', '#(node)']) assert.deepEqual(tags(text), [], text);
});
