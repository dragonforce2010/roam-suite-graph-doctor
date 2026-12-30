// Fixes built from the graph as it is now, not from the scan: text may have been edited since, by
// the user, by another device or by the fix before this one. Reads only.
import type { GraphBlock, GraphPage } from '../../core/src/types.ts';
import type { Change } from '../../core/src/v2/model.ts';
import { hasBlocks, liveReferences, liveString } from '../../core/src/v2/writes.ts';
import { linkMentionChanges, mergeChanges, removeBrokenRefChanges, unlinkedMentions } from './model.ts';
import type { DuplicateGroup, Mention, MentionTerm } from './model.ts';

const titleOf = (api: any, uid: string): string | undefined => api.pull('[:node/title]', [':block/uid', uid])?.[':node/title'];

/** Merge changes for the current references; blocks on pages that `skip` names are left alone. */
export function liveMerge(api: any, group: DuplicateGroup, skip: (pageTitle: string) => boolean = () => false): Change[] {
  if (titleOf(api, group.canonical.uid) !== group.canonical.title) return [];
  const variants = group.variants.filter(v => titleOf(api, v.uid) === v.title);
  const blocks = new Map<string, GraphBlock>(), users = new Map<string, string[]>();
  for (const v of variants) {
    const refs = api.pull('[{:block/_refs [:block/uid :block/string {:block/page [:block/uid :node/title]}]}]', [':block/uid', v.uid])?.[':block/_refs'] ?? [];
    users.set(v.uid, refs.map((b: any) => b[':block/uid']));
    for (const b of refs) blocks.set(b[':block/uid'], { uid: b[':block/uid'], text: b[':block/string'] ?? '', pageUid: b[':block/page']?.[':block/uid'], pageTitle: b[':block/page']?.[':node/title'] });
  }
  const changes = mergeChanges({ ...group, variants }, [...blocks.values()], skip);
  const edited = new Set(changes.flatMap(c => (c.kind === 'update' ? [c.uid] : [])));
  // Roam's own index has the last word: a variant that something still references stays.
  return changes.filter(c => c.kind !== 'delete-page' || (!hasBlocks(api, c.uid) && (users.get(c.uid) ?? []).every(uid => edited.has(uid))));
}

/** Variants that keep blocks of their own while a merge takes their references away. */
export const leftContent = (api: any, group: DuplicateGroup): string[] => group.variants.filter(v => titleOf(api, v.uid) === v.title && hasBlocks(api, v.uid) && liveReferences(api, v.uid).length).map(v => v.title);

/**
 * Pages created after `since` among `uids` and the pages they link to. Reads only these entities:
 * asking for all new pages would go through every title in the graph.
 */
export function createdPages(api: any, uids: Iterable<string>, since: number): GraphPage[] {
  const found = new Map<string, GraphPage>();
  for (const uid of uids) {
    const entity = api.pull('[:block/uid :node/title :create/time {:block/refs [:block/uid :node/title :create/time]}]', [':block/uid', uid]);
    for (const p of entity ? [entity, ...(entity[':block/refs'] ?? [])] : []) if (p[':node/title'] && (p[':create/time'] ?? 0) > since) found.set(p[':block/uid'], { uid: p[':block/uid'], title: p[':node/title'] });
  }
  return [...found.values()];
}

export function liveBrokenRefs(api: any, list: readonly { uid: string; target: string }[]): Change[] {
  return removeBrokenRefChanges(list.flatMap(({ uid, target }) => {
    const text = liveString(api, uid);
    return text === undefined || api.pull('[:block/uid]', [':block/uid', target]) ? [] : [{ uid, text, target }];
  }));
}

/** `known`: all titles of the scan, so that in changed text a longer title still wins over the ones in `list`. */
export function liveMentions(api: any, list: readonly Mention[], known?: ReadonlyMap<string, MentionTerm>): Change[] {
  const byBlock = new Map<string, Mention[]>();
  for (const m of list) if (titleOf(api, m.pageUid) === m.title) byBlock.set(m.blockUid, [...(byBlock.get(m.blockUid) ?? []), m]);
  return [...byBlock].flatMap(([uid, mentions]) => {
    const text = liveString(api, uid);
    if (text === undefined) return [];
    if (text === mentions[0].before) return linkMentionChanges(mentions);
    // The block changed: find the same words again instead of trusting old positions.
    const terms = known ?? new Map(mentions.map((m): [string, MentionTerm] => [m.text.toLowerCase(), { pageUid: m.pageUid, title: m.title, alias: m.text !== m.title, exact: m.text === m.title }]));
    return linkMentionChanges(unlinkedMentions([{ uid, text }], terms).filter(found => mentions.some(m => m.pageUid === found.pageUid)));
  });
}
