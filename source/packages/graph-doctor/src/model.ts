// Graph Doctor: duplicate detection, reference rewriting, fix change sets and the health score.
// Pure functions; Roam reads/writes happen in index.tsx.
import type { GraphBlock, GraphPage } from '../../core/src/types.ts';
import type { Change } from '../../core/src/v2/model.ts';
import { extractReferences } from '../../knowledge/src/references.ts';
import { BUILTIN_PAGES, isJournal } from '../../graph-health/src/analyze.ts';
import type { HealthReport } from '../../graph-health/src/analyze.ts';

/** Last word singularised, case/space/width folded: `Meetings `, `meeting`, `ＭＥＥＴＩＮＧ` share a key. */
export function variantKey(title: string): string {
  const folded = title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return folded.replace(/([a-z]+)$/, word => {
    if (word.length > 4 && /(ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
    if (word.length > 4 && /ies$/.test(word)) return `${word.slice(0, -3)}y`;
    if (word.length > 3 && /[^s]s$/.test(word)) return word.slice(0, -1);
    return word;
  });
}

export interface DuplicateGroup { key: string; canonical: GraphPage; variants: GraphPage[]; references: Record<string, number> }

/** Pages whose titles differ only by case, spacing, width or a plural ending. */
export function duplicateGroups(pages: readonly GraphPage[], referenceCount: ReadonlyMap<string, number>, ignored: (title: string) => boolean = () => false): DuplicateGroup[] {
  const groups = new Map<string, GraphPage[]>();
  for (const page of pages) {
    if (BUILTIN_PAGES.has(page.title) || isJournal(page.title) || ignored(page.title)) continue;
    const key = variantKey(page.title);
    if (key.length < 2) continue;
    groups.set(key, [...(groups.get(key) ?? []), page]);
  }
  const out: DuplicateGroup[] = [];
  for (const [key, members] of groups) {
    if (members.length < 2) continue;
    const refs = (p: GraphPage) => referenceCount.get(p.uid) ?? 0;
    // Keep the most-used spelling; ties keep the shorter, then alphabetical, title.
    const sorted = [...members].sort((a, b) => refs(b) - refs(a) || a.title.length - b.title.length || a.title.localeCompare(b.title));
    out.push({ key, canonical: sorted[0], variants: sorted.slice(1), references: Object.fromEntries(members.map(p => [p.title, refs(p)])) });
  }
  return out.sort((a, b) => b.variants.length - a.variants.length || a.key.localeCompare(b.key));
}

const simpleTag = (title: string) => /^[^\s\[\]#,;!?()"'{}]+$/.test(title) && !/[.:]$/.test(title);

/** Rewrites every reference to page `from` as `to`, keeping its form (link, tag, attribute, alias). */
export function rewriteReferences(text: string, from: string, to: string): string {
  let out = '', cursor = 0;
  for (const ref of extractReferences(text)) {
    if (ref.kind === 'block' || ref.value !== from) continue;
    out += text.slice(cursor, ref.start);
    const raw = text.slice(ref.start, ref.end);
    if (ref.kind === 'tag') out += simpleTag(to) ? `#${to}` : `#[[${to}]]`;
    else out += raw.replace(`[[${from}]]`, `[[${to}]]`);
    cursor = ref.end;
  }
  out += text.slice(cursor);
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Aliases `[text]([[from]])` and `from:: value` attributes, outside inline/fenced code.
  return outsideCode(out, part => part
    .replace(new RegExp(`\\]\\(\\[\\[${esc}\\]\\]\\)`, 'g'), `]([[${to}]])`)
    .replace(new RegExp(`(^|\\n)(\\s*)${esc}::`, 'g'), `$1$2${to}::`));
}

function outsideCode(text: string, fn: (part: string) => string): string {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part, i) => i % 2 ? part : fn(part)).join('');
}

/** Removes `((uid))` outside code and tidies the spaces it leaves. */
export function removeBlockRef(text: string, uid: string): string {
  let out = '', cursor = 0;
  for (const ref of extractReferences(text)) {
    if (ref.kind !== 'block' || ref.value !== uid) continue;
    out += text.slice(cursor, ref.start); cursor = ref.end;
  }
  out += text.slice(cursor);
  return out === text ? text : out.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/^ +| +$/gm, '');
}

/** Block uids whose text references `title`. */
export function referencingBlocks(blocks: readonly GraphBlock[], title: string): GraphBlock[] {
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attr = new RegExp(`(^|\\n)\\s*${esc}::`);
  return blocks.filter(b => b.text.includes(title) && (extractReferences(b.text).some(r => r.kind !== 'block' && r.value === title) || attr.test(b.text)));
}

/** Merge = point every reference at the canonical title; empty variant pages can then be removed separately. */
export function mergeChanges(group: DuplicateGroup, blocks: readonly GraphBlock[]): Change[] {
  const changes: Change[] = [];
  const edited = new Map<string, string>();
  for (const variant of group.variants) {
    for (const block of referencingBlocks(blocks, variant.title)) {
      const before = edited.get(block.uid) ?? block.text;
      const after = rewriteReferences(before, variant.title, group.canonical.title);
      if (after !== before) edited.set(block.uid, after);
    }
  }
  for (const [uid, after] of edited) {
    const before = blocks.find(b => b.uid === uid)!.text;
    if (after !== before) changes.push({ kind: 'update', uid, before, after });
  }
  // (seen in Roam) after re-pointing references the variant pages stayed behind, empty, and kept
  // the group listed. A variant with no blocks of its own is removed too (undo recreates it).
  for (const variant of group.variants) if (!blocks.some(b => b.pageUid === variant.uid)) changes.push({ kind: 'delete-page', uid: variant.uid, title: variant.title });
  return changes;
}

export function removeBrokenRefChanges(sources: readonly { uid: string; text: string; target: string }[]): Change[] {
  const byBlock = new Map<string, { before: string; after: string }>();
  for (const s of sources) {
    const prev = byBlock.get(s.uid) ?? { before: s.text, after: s.text };
    prev.after = removeBlockRef(prev.after, s.target);
    byBlock.set(s.uid, prev);
  }
  return [...byBlock].filter(([, v]) => v.after !== v.before).map(([uid, v]) => ({ kind: 'update', uid, before: v.before, after: v.after }));
}

export interface Diagnosis { report: HealthReport; duplicates: DuplicateGroup[]; score: number; certain: number; review: number }

/**
 * 0–100. Only certain problems count: broken block refs, unresolved pages, duplicate spellings.
 * Empty and isolated pages are listed for review but never lower the score.
 */
export function healthScore(report: HealthReport, duplicates: readonly DuplicateGroup[]): { score: number; certain: number; review: number } {
  const certainFindings = report.findings.filter(f => f.kind === 'invalid-block-reference' || f.kind === 'missing-page-reference').length;
  const dupVariants = duplicates.reduce((n, g) => n + g.variants.length, 0);
  const certain = certainFindings + dupVariants;
  const review = report.findings.length - certainFindings;
  const size = Math.max(1, report.scannedPages);
  return { score: Math.round(100 * size / (size + 2 * certain)), certain, review };
}

export interface TagUse { title: string; uid: string; uses: number; variantOf?: string }

/** Tag inventory: how many blocks use each page as `#tag`, with duplicate-spelling hints. */
export function tagInventory(blocks: readonly GraphBlock[], pages: readonly GraphPage[], duplicates: readonly DuplicateGroup[]): TagUse[] {
  const uses = new Map<string, number>();
  for (const b of blocks) {
    if (!b.text.includes('#')) continue;
    const tags = new Set(extractReferences(b.text).filter(r => r.kind === 'tag').map(r => r.value));
    for (const tag of tags) uses.set(tag, (uses.get(tag) ?? 0) + 1);
  }
  const byTitle = new Map(pages.map(p => [p.title, p]));
  const variantOf = new Map(duplicates.flatMap(g => g.variants.map(v => [v.title, g.canonical.title] as const)));
  return [...uses].filter(([title]) => byTitle.has(title) && !BUILTIN_PAGES.has(title))
    .map(([title, n]) => ({ title, uid: byTitle.get(title)!.uid, uses: n, variantOf: variantOf.get(title) }))
    .sort((a, b) => b.uses - a.uses || a.title.localeCompare(b.title));
}
