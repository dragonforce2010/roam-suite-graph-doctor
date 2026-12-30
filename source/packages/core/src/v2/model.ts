// Pure helpers shared by the v2 extensions: safe-write change sets, inline component
// arguments and theme detection. No DOM or Roam access here, so everything is unit-tested.

export interface BlockSnapshot { uid: string; string: string; open?: boolean; heading?: number; children: BlockSnapshot[] }

export type Change =
  | { kind: 'update'; uid: string; before: string; after: string }
  | { kind: 'create'; uid: string; parent: string; order: number; string: string; open?: boolean; heading?: number }
  | { kind: 'delete'; parent: string; order: number; snapshot: BlockSnapshot }
  | { kind: 'move'; uid: string; from: { parent: string; order: number }; to: { parent: string; order: number } }
  | { kind: 'rename-page'; uid: string; before: string; after: string }
  | { kind: 'delete-page'; uid: string; title: string }
  | { kind: 'create-page'; uid: string; title: string };

export interface ChangeRecord { id: string; label: string; at: number; changes: Change[] }

/** Operations that undo `changes`, in the order they must run (reverse of application). */
export function inverse(changes: readonly Change[]): Change[] {
  return [...changes].reverse().map((change): Change => {
    switch (change.kind) {
      case 'update': return { kind: 'update', uid: change.uid, before: change.after, after: change.before };
      case 'rename-page': return { kind: 'rename-page', uid: change.uid, before: change.after, after: change.before };
      case 'move': return { kind: 'move', uid: change.uid, from: change.to, to: change.from };
      case 'create': return { kind: 'delete', parent: change.parent, order: change.order, snapshot: { uid: change.uid, string: change.string, children: [] } };
      case 'delete': return { kind: 'create', uid: change.snapshot.uid, parent: change.parent, order: change.order, string: change.snapshot.string };
      case 'delete-page': return { kind: 'create-page', uid: change.uid, title: change.title };
      case 'create-page': return { kind: 'delete-page', uid: change.uid, title: change.title };
    }
  });
}

/** Undoing a delete must recreate the whole subtree, not only its root block. */
export function expandRestores(changes: readonly Change[], deleted: ReadonlyMap<string, BlockSnapshot>): Change[] {
  const out: Change[] = [];
  const restore = (snap: BlockSnapshot, parent: string, order: number) => {
    out.push({ kind: 'create', uid: snap.uid, parent, order, string: snap.string, ...(snap.open === false ? { open: false } : {}), ...(snap.heading ? { heading: snap.heading } : {}) });
    snap.children.forEach((child, i) => restore(child, snap.uid, i));
  };
  for (const change of changes) {
    const snap = change.kind === 'create' ? deleted.get(change.uid) : undefined;
    if (change.kind === 'create' && snap) restore(snap, change.parent, change.order); else out.push(change);
  }
  return out;
}

/** Count of blocks a change set touches, including every block inside deleted subtrees. */
export function blockCount(changes: readonly Change[]): number {
  const size = (s: BlockSnapshot): number => 1 + s.children.reduce((n, c) => n + size(c), 0);
  return changes.reduce((n, c) => n + (c.kind === 'delete' ? size(c.snapshot) : 1), 0);
}

export const CONFIRM_THRESHOLD = 20;
export const LOG_LIMIT = 20;
/** Records hold full block text, so the log is bounded by size as well as by count. */
export const LOG_CHARS = 200_000;

/** Newest first. Older records make room; the newest always stays, because it was promised to be undoable. */
export function pushRecord(log: readonly ChangeRecord[], record: ChangeRecord): ChangeRecord[] {
  const out = [record];
  let size = JSON.stringify(record).length;
  for (const r of log.filter(r => r.id !== record.id).slice(0, LOG_LIMIT - 1)) {
    size += JSON.stringify(r).length;
    if (size > LOG_CHARS) break;
    out.push(r);
  }
  return out;
}

/** Word-level diff for previews: unchanged, removed and added runs. */
export function diffWords(before: string, after: string): { text: string; op: 'same' | 'del' | 'add' }[] {
  // Roam references are atomic tokens, so a renamed `[[two words]]` reads as one replacement.
  const tokens = (t: string) => t.split(/(#?\[\[[^\]]*\]\]|\(\([\w-]{9}\)\)|\s+)/).filter(Boolean);
  const a = tokens(before), b = tokens(after);
  const n = a.length, m = b.length;
  if (n * m > 250_000) return [{ text: before, op: 'del' }, { text: after, op: 'add' }];
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: { text: string; op: 'same' | 'del' | 'add' }[] = [];
  const push = (text: string, op: 'same' | 'del' | 'add') => { const last = out[out.length - 1]; if (last?.op === op) last.text += text; else if (text) out.push({ text, op }); };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { push(a[i], 'same'); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) push(a[i++], 'del');
    else push(b[j++], 'add');
  }
  while (i < n) push(a[i++], 'del');
  while (j < m) push(b[j++], 'add');
  return out;
}

/**
 * Arguments of every `{{name ...}}` component in a block string. Accepts `{{name}}`, `{{name: a | b}}`
 * and `{{[[name]]: a | b}}`. A `|` or `}` inside a `[[page title]]` belongs to the title.
 */
export function components(text: string, name: string): string[][] {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const open = new RegExp(`\\{\\{\\s*(?:\\[\\[${escaped}\\]\\]|${escaped})\\s*(:|(?=\\}\\}))`, 'g');
  const out: string[][] = [];
  for (let match = open.exec(text); match; match = open.exec(text)) {
    const args = ['']; let depth = 0, i = open.lastIndex, closed = false;
    while (i < text.length) {
      const pair = text.slice(i, i + 2);
      if (pair === '[[' || pair === ']]' && depth) { depth += pair === '[[' ? 1 : -1; args[args.length - 1] += pair; i += 2; continue; }
      if (pair === '}}' && !depth) { closed = true; i += 2; break; }
      if (text[i] === '|' && !depth) args.push(''); else args[args.length - 1] += text[i];
      i++;
    }
    if (closed) { out.push(args.map(s => s.trim()).filter(Boolean)); open.lastIndex = i; }
  }
  return out;
}
/** Arguments of the `index`-th `{{name ...}}` component, or null. */
export const componentArgs = (text: string, name: string, index = 0): string[] | null => components(text, name)[index] ?? null;

/** Relative luminance of a CSS rgb()/rgba() colour; null for transparent or unparsable. */
export function luminance(color: string): number | null {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(color);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  const ch = (v: string) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(m[1]) + 0.7152 * ch(m[2]) + 0.0722 * ch(m[3]);
}

/** Dark when the first opaque background (innermost first) is darker than mid-grey. */
export function isDarkBackground(backgrounds: readonly string[]): boolean {
  for (const bg of backgrounds) { const l = luminance(bg); if (l !== null) return l < 0.2; }
  return false;
}

/** Roam block DOM ids end with the 9-character block uid. */
export function uidFromBlockId(id: string | null | undefined): string | null {
  const m = /([\w-]{9})$/.exec(id ?? '');
  return m ? m[1] : null;
}

/** `1 reference`, `2 references`: English counts that read naturally. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** First opaque, saturated colour (the theme's link colour); null keeps the built-in accent. */
export function pickAccent(colors: readonly string[]): string | null {
  for (const c of colors) {
    const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(c);
    if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) continue;
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    if (Math.max(r, g, b) - Math.min(r, g, b) >= 40) return c;
  }
  return null;
}

export type SampleBlock = string | { text: string; children?: SampleBlock[] };
export interface SampleStep { uid: string; parent: string; order: number; string: string }

/** Sample page outline → block creates in dependency order (parents before children). */
export function sampleSteps(pageUid: string, blocks: readonly SampleBlock[], uid: () => string): SampleStep[] {
  const out: SampleStep[] = [];
  const walk = (list: readonly SampleBlock[], parent: string) => list.forEach((b, order) => {
    const node = typeof b === 'string' ? { text: b } : b;
    const step = { uid: uid(), parent, order, string: node.text }; out.push(step);
    if (node.children?.length) walk(node.children, step.uid);
  });
  walk(blocks, pageUid);
  return out;
}
