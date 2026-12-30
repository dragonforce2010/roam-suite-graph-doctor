// Safe writes: every change is compared with the live graph right before it runs. What no longer
// matches is skipped and reported, never overwritten. No DOM or React here, so it is unit-tested.
import { expandRestores, inverse, pushRecord } from './model.ts';
import type { BlockSnapshot, Change, ChangeRecord } from './model.ts';

export interface WriteHost {
  api: any;
  read(): ChangeRecord[];
  save(log: ChangeRecord[]): Promise<void>;
  /** Called before pages are created, so guards do not react to them. */
  announce?(changes: readonly Change[]): void;
}
/** `changes` are the ones that ran; `skipped` no longer matched the graph. */
export interface Applied extends ChangeRecord { skipped: Change[] }

const SETTLE_MS = 2000;
async function until(check: () => boolean, ms = SETTLE_MS): Promise<boolean> {
  for (const end = Date.now() + ms; ;) {
    if (check()) return true;
    if (Date.now() >= end) return false;
    await new Promise(r => setTimeout(r, 40));
  }
}

export function takeSnapshot(api: any, uid: string): BlockSnapshot | null {
  const p = api.pull('[:block/uid :block/string :block/open :block/heading :block/order {:block/children ...}]', [':block/uid', uid]);
  if (!p) return null;
  const walk = (b: any): BlockSnapshot => ({ uid: b[':block/uid'], string: b[':block/string'] ?? '', open: b[':block/open'], heading: b[':block/heading'], children: [...(b[':block/children'] ?? [])].sort((x: any, y: any) => (x[':block/order'] ?? 0) - (y[':block/order'] ?? 0)).map(walk) });
  return walk(p);
}
const sameContent = (a: BlockSnapshot, b: BlockSnapshot): boolean => a.uid === b.uid && a.string === b.string && a.children.length === b.children.length && a.children.every((c, i) => sameContent(c, b.children[i]));

const exists = (api: any, uid: string) => !!api.pull('[:block/uid]', [':block/uid', uid]);
const titled = (api: any, title: string) => !!api.pull('[:block/uid]', [':node/title', title]);
export const liveString = (api: any, uid: string): string | undefined => api.pull('[:block/string]', [':block/uid', uid])?.[':block/string'];
/** Uids of the blocks that reference a page, straight from Roam's index (includes attributes and nested links). */
export const liveReferences = (api: any, uid: string): string[] => (api.pull('[{:block/_refs [:block/uid]}]', [':block/uid', uid])?.[':block/_refs'] ?? []).map((b: any) => b[':block/uid']);
export const hasBlocks = (api: any, pageUid: string): boolean => !!api.pull('[{:block/children [:block/uid]}]', [':block/uid', pageUid])?.[':block/children']?.length;

/** True when the graph no longer looks the way this change expects. */
async function conflicts(api: any, c: Change): Promise<boolean> {
  switch (c.kind) {
    case 'update': return liveString(api, c.uid) !== c.before;
    case 'create': return exists(api, c.uid) || !exists(api, c.parent);
    case 'delete': { const now = takeSnapshot(api, c.snapshot.uid); return !now || !sameContent(now, c.snapshot); }
    case 'move': return !exists(api, c.to.parent) || !(api.pull('[{:block/_children [:block/uid]}]', [':block/uid', c.uid])?.[':block/_children'] ?? []).some((p: any) => p[':block/uid'] === c.from.parent);
    case 'rename-page': return api.pull('[:node/title]', [':block/uid', c.uid])?.[':node/title'] !== c.before || titled(api, c.after);
    case 'create-page': return exists(api, c.uid) || titled(api, c.title);
    // Only pages without content and without references; references rewritten a moment ago need time to leave the index.
    case 'delete-page': return !exists(api, c.uid) || hasBlocks(api, c.uid) || !(await until(() => !liveReferences(api, c.uid).length)) || hasBlocks(api, c.uid);
  }
}

async function run(api: any, c: Change): Promise<void> {
  switch (c.kind) {
    case 'update': return api.data.block.update({ block: { uid: c.uid, string: c.after } });
    case 'create': return api.data.block.create({ location: { 'parent-uid': c.parent, order: c.order }, block: { uid: c.uid, string: c.string, ...(c.open === false ? { open: false } : {}), ...(c.heading ? { heading: c.heading } : {}) } });
    case 'delete': return api.data.block.delete({ block: { uid: c.snapshot.uid } });
    case 'move': return api.data.block.move({ location: { 'parent-uid': c.to.parent, order: c.to.order }, block: { uid: c.uid } });
    case 'rename-page': return api.data.page.update({ page: { uid: c.uid, title: c.after } });
    case 'delete-page': return api.data.page.delete({ page: { uid: c.uid } });
    case 'create-page': return api.data.page.create({ page: { uid: c.uid, title: c.title } });
  }
}
/** Roam's writes become visible to `pull` a moment later; the next fix must read the new text. */
const settle = (api: any, changes: readonly Change[]) => until(() => changes.every(c => c.kind !== 'update' || liveString(api, c.uid) === c.after), 1000);

export function createWrites(host: WriteHost) {
  const { api } = host;
  return {
    log: host.read,
    snapshot: (uid: string) => takeSnapshot(api, uid),
    async apply(label: string, changes: Change[]): Promise<Applied> {
      const record: ChangeRecord = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label, at: Date.now(), changes };
      // Log first: if the tab dies midway, the record still describes what may have run.
      await host.save(pushRecord(host.read(), record));
      host.announce?.(changes);
      const done: Change[] = [], skipped: Change[] = [];
      try {
        for (const c of changes) {
          if (await conflicts(api, c)) { skipped.push(c); continue; }
          await run(api, c); done.push(c);
        }
        await settle(api, done);
      } finally {
        // Then keep only what really ran, so undo never touches a block this fix left alone.
        if (done.length < changes.length) { const rest = host.read().filter(r => r.id !== record.id); await host.save(done.length ? pushRecord(rest, { ...record, changes: done }) : rest); }
      }
      return { ...record, changes: done, skipped };
    },
    /** Reverses a record; changes whose blocks were edited since stay in the log with their original text. */
    async undo(recordId: string): Promise<{ undone: number; conflicts: number }> {
      const record = host.read().find(r => r.id === recordId);
      if (!record) throw new Error('This change is no longer in the log.');
      const deleted = new Map<string, BlockSnapshot>();
      for (const c of record.changes) if (c.kind === 'delete') deleted.set(c.snapshot.uid, c.snapshot);
      host.announce?.(inverse(record.changes));
      const left = [...record.changes], kept: Change[] = [], restored: Change[] = [];
      try {
        while (left.length) {
          const original = left[left.length - 1];
          const steps = expandRestores(inverse([original]), deleted);
          if (await conflicts(api, steps[0])) kept.unshift(original);
          else for (const step of steps) { await run(api, step); restored.push(step); }
          left.pop();
        }
        await settle(api, restored);
      } finally {
        const changes = [...left, ...kept];
        await host.save(host.read().flatMap(r => (r.id !== recordId ? [r] : changes.length ? [{ ...r, changes }] : [])));
      }
      return { undone: record.changes.length - kept.length, conflicts: kept.length };
    },
  };
}
