// Graph Doctor: duplicate detection, reference rewriting, fix change sets and the health score.
// Pure functions; Roam reads/writes happen in index.tsx.
import type { GraphBlock, GraphPage } from '../../core/src/types.ts';
import type { Change } from '../../core/src/v2/model.ts';
import { extractReferences, maskNonReferences, TAG_CHARS } from '../../knowledge/src/references.ts';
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

/** Titles that are safe as a bare `#tag`. Others get brackets: `#Node.js` is easily read as `#Node`. */
const simpleTag = (title: string) => /^[\p{L}\p{N}_/-]+$/u.test(title);
const tagChar = new RegExp(`^${TAG_CHARS}`, 'u');

/** Rewrites every reference to page `from` as `to`, keeping its form (link, tag, attribute, alias). */
export function rewriteReferences(text: string, from: string, to: string): string {
  let out = '', cursor = 0;
  for (const ref of extractReferences(text)) {
    if (ref.kind === 'block' || (ref.exact ?? ref.value) !== from) continue;
    out += text.slice(cursor, ref.start);
    if (ref.kind === 'tag') out += simpleTag(to) && !tagChar.test(text.slice(ref.end, ref.end + 2)) ? `#${to}` : `#[[${to}]]`;
    else out += `[[${to}]]`;
    cursor = ref.end;
  }
  out += text.slice(cursor);
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Aliases `[text]([[from]])` and `from:: value` attributes, outside inline/fenced code.
  // Replacer functions: in a replacement string, the `$1` of a title like "$100 Startup" is a placeholder.
  return outsideCode(out, part => part
    .replace(new RegExp(`\\]\\(\\[\\[${esc}\\]\\]\\)`, 'g'), () => `]([[${to}]])`)
    .replace(new RegExp(`(^|\\n)(\\s*)${esc}::`, 'g'), (_, line: string, space: string) => `${line}${space}${to}::`));
}

function outsideCode(text: string, fn: (part: string) => string): string {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part, i) => i % 2 ? part : fn(part)).join('');
}

/** Removes `((uid))` outside code and tidies the spaces it leaves. An embed or other component that holds nothing else goes with it. */
export function removeBlockRef(text: string, uid: string): string {
  let out = '', cursor = 0, removed = false;
  // Only the spaces next to a removed reference change; indentation and code elsewhere stay as they are.
  const join = (rest: string) => {
    if (!removed) { out += rest; return; }
    const atLineStart = !out || /\n[ \t]*$/.test(out);
    if (/^[ \t]*(\n|$)/.test(rest)) { out = out.replace(/[ \t]+$/, ''); rest = rest.replace(/^[ \t]+/, ''); }
    else if (atLineStart || /[ \t(]$/.test(out)) rest = rest.replace(/^[ \t]+/, '');
    if (/^[,.;:!?)]/.test(rest) && !atLineStart) out = out.replace(/[ \t]+$/, '');
    out += rest;
  };
  for (const ref of extractReferences(text)) {
    if (ref.kind !== 'block' || ref.value !== uid) continue;
    const open = /\{\{\s*(?:\[\[[^[\]]+\]\]|[\w-]+)\s*:\s*$/.exec(text.slice(cursor, ref.start)), close = /^\s*\}\}/.exec(text.slice(ref.end));
    const whole = open && close;
    join(text.slice(cursor, whole ? cursor + open.index : ref.start)); cursor = whole ? ref.end + close[0].length : ref.end; removed = true;
  }
  join(text.slice(cursor));
  return out;
}

/** Whether `text` references the page: as a link, tag, attribute or alias, or inside another title (`[[[[Meeting]] notes]]`). */
export function referencesPage(text: string, title: string): boolean {
  if (!text.includes(title)) return false;
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return extractReferences(text).some(r => { const name = r.exact ?? r.value; return r.kind !== 'block' && (name === title || (name.includes('[[') && referencesPage(name, title))); })
    || outsideCode(text, part => (new RegExp(`(^|\\n)\\s*${esc}::|\\]\\(\\[\\[${esc}\\]\\]\\)`).test(part) ? '\0' : '')).includes('\0');
}

/** Block uids whose text references `title`. */
export function referencingBlocks(blocks: readonly GraphBlock[], title: string): GraphBlock[] {
  return blocks.filter(b => referencesPage(b.text, title));
}

/**
 * One pass over the graph, then per group only the blocks that can matter to its merge: those that
 * may reference a variant (a superset, `mergeChanges` checks them) and one block of each variant page.
 */
export function referenceIndex(blocks: readonly GraphBlock[]): (group: DuplicateGroup) => GraphBlock[] {
  const byTitle = new Map<string, GraphBlock[]>(), ofPage = new Map<string, GraphBlock>();
  const bare = new RegExp(`#(${TAG_CHARS}+)`, 'gu');
  for (const b of blocks) {
    if (b.pageUid && !ofPage.has(b.pageUid)) ofPage.set(b.pageUid, b);
    const names = new Set<string>();
    if (b.text.includes('[[')) {
      const open: number[] = [];
      for (const m of b.text.matchAll(/\[\[|\]\]/g)) {
        if (m[0] === '[[') { open.push(m.index! + 2); continue; }
        // `[[a]]]]` closes inner titles first; an unmatched `[[` before them must not hide the outer ones.
        for (const start of open.slice(-6)) { const name = b.text.slice(start, m.index); names.add(name); names.add(name.trim()); }
        open.pop();
      }
    }
    if (b.text.includes('#')) for (const m of b.text.matchAll(bare)) names.add(m[1]);
    if (b.text.includes('::')) for (const line of b.text.split('\n')) for (let at = line.indexOf('::'); at >= 0; at = line.indexOf('::', at + 1)) names.add(line.slice(0, at).trimStart());
    for (const name of names) { const list = byTitle.get(name); if (list) list.push(b); else byTitle.set(name, [b]); }
  }
  return group => [...new Set(group.variants.flatMap(v => [...(byTitle.get(v.title) ?? []), ...(ofPage.has(v.uid) ? [ofPage.get(v.uid)!] : [])]))];
}

/** Merge = point every reference at the canonical title, then remove variant pages that are empty and unused. */
export function mergeChanges(group: DuplicateGroup, blocks: readonly GraphBlock[], skip: (pageTitle: string) => boolean = () => false): Change[] {
  const changes: Change[] = [];
  const edited = new Map<string, string>();
  for (const variant of group.variants) {
    for (const block of referencingBlocks(blocks, variant.title)) {
      if (skip(block.pageTitle ?? '')) continue;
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
  // the group listed. A variant with no blocks of its own is removed too (undo recreates it), unless
  // something still references it: a page title that contains it, or a block on an ignored page.
  for (const variant of group.variants) if (!blocks.some(b => b.pageUid === variant.uid || referencesPage(edited.get(b.uid) ?? b.text, variant.title))) changes.push({ kind: 'delete-page', uid: variant.uid, title: variant.title });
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
export function healthScore(report: Pick<HealthReport, 'findings' | 'scannedPages'>, duplicates: readonly DuplicateGroup[]): { score: number; certain: number; review: number } {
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

// ---- 1.1: unlinked mentions, page hygiene, spelling guard, history, snippets ----

export interface MentionTerm { pageUid: string; title: string; alias: boolean; exact: boolean }
const word = /[\p{L}\p{N}]+/gu;
/** Lower case with every offset unchanged: a few letters, such as İ, would grow. */
const fold = (s: string) => { const lower = s.toLowerCase(); return lower.length === s.length ? lower : s.split('').map(c => (c.toLowerCase().length === 1 ? c.toLowerCase() : c)).join(''); };
const firstWord = (folded: string) => folded.match(/[\p{L}\p{N}]+/u)?.[0] ?? '';
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const joins = (c: string | undefined) => !!c && (isWordChar(c) || /[-/_.@]/.test(c));

/**
 * Search terms per page: titles that are linked as pages somewhere (not only used as #tags or attribute
 * names), plus alias texts already written for them. One-word titles must match their exact case,
 * so "Demo" the project is not found in "a demo" (seen in Roam: noisy list).
 */
export function mentionTerms(pages: readonly GraphPage[], blocks: readonly GraphBlock[], referenceCount: ReadonlyMap<string, number>, ignored: (title: string) => boolean = () => false): Map<string, MentionTerm> {
  const terms = new Map<string, MentionTerm>();
  const byTitle = new Map(pages.map(p => [p.title, p]));
  const attributes = new Set<string>(), linked = new Set<string>();
  const aliasRe = /\[([^\]\n]{3,60})\]\(\[\[([^\]]+)\]\]\)/g;
  for (const b of blocks) {
    if (b.text.includes('::')) for (const m of b.text.matchAll(/(?:^|\n)\s*([^:\n`]+?)::/g)) attributes.add(m[1].trim());
    if (b.text.includes('[[')) for (const r of extractReferences(b.text)) if (r.kind === 'page') linked.add(r.value);
    if (b.text.includes('](')) for (const m of b.text.matchAll(aliasRe)) linked.add(m[2]);
  }
  // A one-word, all-lowercase title ("roadmap", "feedback") is a category, not a name worth linking in prose.
  const usable = (t: string) => t.trim().length >= 4 && /\p{L}/u.test(t) && !BUILTIN_PAGES.has(t) && !isJournal(t) && !ignored(t) && !attributes.has(t) && linked.has(t) && !(!/\s/.test(t.trim()) && t === t.toLowerCase());
  for (const p of pages) if ((referenceCount.get(p.uid) ?? 0) > 0 && usable(p.title)) terms.set(fold(p.title), { pageUid: p.uid, title: p.title, alias: false, exact: !/\s/.test(p.title.trim()) });
  for (const b of blocks) {
    if (!b.text.includes('](')) continue;
    for (const m of b.text.matchAll(aliasRe)) {
      const target = byTitle.get(m[2]); const key = fold(m[1].trim());
      if (target && key !== fold(target.title) && !terms.has(key) && usable(target.title) && firstWord(key)) terms.set(key, { pageUid: target.uid, title: target.title, alias: true, exact: false });
    }
  }
  return terms;
}

export interface Mention { blockUid: string; before: string; start: number; end: number; text: string; title: string; pageUid: string }

/**
 * Plain-text occurrences of a term outside links, tags, code, queries and URLs, in blocks that do not
 * already link the page. Where titles overlap, the words belong to the longest one.
 */
export function unlinkedMentions(blocks: readonly GraphBlock[], terms: ReadonlyMap<string, MentionTerm>, limit = 2000): Mention[] {
  const byFirst = new Map<string, string[]>();
  for (const key of terms.keys()) { const f = firstWord(key); if (f) byFirst.set(f, [...(byFirst.get(f) ?? []), key]); }
  const out: Mention[] = [];
  for (const b of blocks) {
    if (out.length >= limit) break;
    const lower = fold(b.text);
    let masked: boolean[] | null = null;
    const hits: { start: number; end: number; term: MentionTerm }[] = [];
    for (const w of lower.matchAll(word)) for (const key of byFirst.get(w[0]) ?? []) {
      const start = w.index!, end = start + key.length, term = terms.get(key)!;
      if (!lower.startsWith(key, start) || joins(b.text[end]) || joins(b.text[start - 1])) continue;
      if (term.exact && b.text.slice(start, end) !== term.title) continue;
      masked ??= maskOf(b.text);
      if (!masked.slice(start, end).some(Boolean)) hits.push({ start, end, term });
    }
    if (!hits.length) continue;
    const taken: typeof hits = [];
    for (const h of hits.sort((a, z) => (z.end - z.start) - (a.end - a.start) || a.start - z.start)) if (!taken.some(t => h.start < t.end && t.start < h.end)) taken.push(h);
    const linked = new Set(extractReferences(b.text).filter(r => r.kind !== 'block').map(r => r.value).concat([...b.text.matchAll(/\]\(\[\[([^\]]+)\]\]\)/g)].map(m => m[1])));
    const seen = new Set<string>();
    for (const { start, end, term } of taken.sort((a, z) => a.start - z.start)) {
      if (term.pageUid === b.pageUid || seen.has(term.pageUid) || linked.has(term.title)) continue;
      seen.add(term.pageUid);
      out.push({ blockUid: b.uid, before: b.text, start, end, text: b.text.slice(start, end), title: term.title, pageUid: term.pageUid });
    }
  }
  return out;
}

const NOT_PROSE = [
  /```[\s\S]*?(?:```|$)/g, /`[^`]*`/g, // Roam ends a code block right after its last line, and inline code may span lines
  /\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+|www\.\S+/g, /\$\$[\s\S]*?\$\$/g, /[^\s:]+::/g,
  /^[^\n`]*?::/g, // an attribute: in Roam its name is all the text before the first `::`
  /^\s*:(?:q|hiccup)(?![\w-])[\s\S]*/g, // the whole block is a query or markup
];
/** One flag per UTF-16 unit, like every offset here: true where a link must not be added. */
function maskOf(text: string): boolean[] {
  const visible = maskNonReferences(text);
  const m = Array.from({ length: text.length }, (_, i) => visible[i] !== text[i]);
  const cover = (a: number, z: number) => { for (let i = a; i < z; i++) m[i] = true; };
  for (const r of extractReferences(text)) cover(r.start, r.end);
  for (const re of NOT_PROSE) for (const x of text.matchAll(re)) cover(x.index!, x.index! + x[0].length);
  // Components nest: `{{[[query]]: {and: {search: Ana} [[x]]}}}`, and so do SmartBlocks commands:
  // `<%IF:<%GET:x%>=y%>`. One that never closes runs to the end.
  for (const [first, open, close] of [['{{', '{', '}'], ['<%', '<%', '%>']]) for (let start = text.indexOf(first); start >= 0;) {
    let depth = 0, end = start;
    do { if (text.startsWith(open, end)) { depth++; end += open.length; } else if (text.startsWith(close, end)) { depth--; end += close.length; } else end++; } while (depth && end < text.length);
    cover(start, end); start = text.indexOf(first, end);
  }
  return m;
}

/** One update per block; the written text stays visible as an alias when its case differs from the title. */
export function linkMentionChanges(mentions: readonly Mention[]): Change[] {
  const byBlock = new Map<string, Mention[]>();
  for (const m of mentions) byBlock.set(m.blockUid, [...(byBlock.get(m.blockUid) ?? []), m]);
  return [...byBlock].map(([uid, list]) => {
    let after = list[0].before, from = Infinity;
    // From the end; of two that overlap only the longer is written.
    const longest = list.filter(m => !list.some(o => o !== m && m.start < o.end && o.start < m.end && o.end - o.start > m.end - m.start));
    for (const m of longest.sort((a, b) => b.start - a.start)) if (m.end <= from) { from = m.start; after = after.slice(0, m.start) + (m.text === m.title ? `[[${m.title}]]` : `[${m.text}]([[${m.title}]])`) + after.slice(m.end); }
    return { kind: 'update', uid, before: list[0].before, after } as Change;
  });
}

export interface PageSize { uid: string; title: string; blocks: number; chars: number }
export function oversizedPages(pages: readonly GraphPage[], blocks: readonly GraphBlock[], limits = { blocks: 400, chars: 40_000 }): PageSize[] {
  const size = new Map<string, { blocks: number; chars: number }>();
  for (const b of blocks) { if (!b.pageUid) continue; const s = size.get(b.pageUid) ?? { blocks: 0, chars: 0 }; s.blocks++; s.chars += b.text.length; size.set(b.pageUid, s); }
  return pages.flatMap(p => { const s = size.get(p.uid); return s && (s.blocks > limits.blocks || s.chars > limits.chars) && !isJournal(p.title) ? [{ uid: p.uid, title: p.title, ...s }] : []; })
    .sort((a, b) => b.blocks - a.blocks);
}

/** Pages with no blocks, no references and no namespace children: leftovers from renames and typos. */
export function emptyUnreferenced(pages: readonly GraphPage[], blocks: readonly GraphBlock[], referenceCount: ReadonlyMap<string, number>, ignored: (title: string) => boolean = () => false): GraphPage[] {
  const withBlocks = new Set(blocks.map(b => b.pageUid));
  const parents = new Set(pages.flatMap(p => p.title.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))));
  return pages.filter(p => !withBlocks.has(p.uid) && !(referenceCount.get(p.uid) ?? 0) && !isJournal(p.title) && !BUILTIN_PAGES.has(p.title) && !parents.has(p.title) && !ignored(p.title) && !p.title.startsWith('roam/'));
}

/** The established page a newly created variant probably meant. */
export function guardMatch(created: GraphPage, pages: readonly GraphPage[], referenceCount: ReadonlyMap<string, number>): GraphPage | null {
  if (BUILTIN_PAGES.has(created.title) || isJournal(created.title)) return null;
  const key = variantKey(created.title); if (key.length < 3) return null;
  const refs = (p: GraphPage) => referenceCount.get(p.uid) ?? 0;
  return pages.filter(p => p.uid !== created.uid && p.title !== created.title && variantKey(p.title) === key && !isJournal(p.title))
    .sort((a, b) => refs(b) - refs(a) || a.title.length - b.title.length)[0] ?? null;
}

export interface HistoryEntry { at: number; score: number; certain: number }
/** One entry per (UTC) day, newest 120 days. */
export function pushHistory(list: readonly HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const day = (t: number) => Math.floor(t / 86_400_000);
  return [...list.filter(e => day(e.at) !== day(entry.at)), entry].sort((a, b) => a.at - b.at).slice(-120);
}

export type SnippetPart = { kind: 'text' | 'page' | 'tag' | 'block' | 'broken' | 'bold' | 'task'; text: string };
/** Block text as display parts, so rows never show raw `((uid))` or `[[ ]]` markup. */
export function snippetParts(text: string, broken?: string): SnippetPart[] {
  const out: SnippetPart[] = [];
  const re = new RegExp(String.raw`\{\{\s*(?:\[\[)?(TODO|DONE)(?:\]\])?\s*\}\}|\(\(([\w\-]{9})\)\)|#\[\[([^\]]+)\]\]|\[([^\]\n]+)\]\(\[\[[^\]]+\]\]\)|\[\[((?:[^\[\]]|\[[^\[\]]*\])+)\]\]|#(${TAG_CHARS}+)|\*\*([^*\n]+)\*\*`, 'gu');
  let cursor = 0;
  const push = (p: SnippetPart) => { const last = out[out.length - 1]; if (p.kind === 'text' && last?.kind === 'text') last.text += p.text; else if (p.text) out.push(p); };
  for (const m of text.matchAll(re)) {
    if (m[6] && m.index! > 0 && !/[\s(]/.test(text[m.index! - 1])) continue;
    push({ kind: 'text', text: text.slice(cursor, m.index) });
    if (m[1]) push({ kind: 'task', text: m[1] });
    else if (m[2]) push({ kind: m[2] === broken ? 'broken' : 'block', text: m[2] });
    else if (m[3] || m[6]) push({ kind: 'tag', text: m[3] ?? m[6] });
    else if (m[4]) push({ kind: 'page', text: m[4] });
    else if (m[5]) push({ kind: 'page', text: m[5] });
    else if (m[7]) push({ kind: 'bold', text: m[7] });
    cursor = m.index! + m[0].length;
  }
  push({ kind: 'text', text: text.slice(cursor) });
  return out;
}

/** Roam markup flattened for quotes: tasks as glyphs, links as their text, block refs as ↗. */
export const readable = (text: string) => text
  .replace(/\{\{\s*(?:\[\[)?(TODO|DONE)(?:\]\])?\s*\}\}/g, (_, s) => (s === 'DONE' ? '☑' : '☐'))
  .replace(/\[([^\]\n]+)\]\(\[\[[^\]]+\]\]\)/g, '$1').replace(/#\[\[([^\]]+)\]\]/g, '#$1').replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\(\([\w-]{9}\)\)/g, '↗').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\^\^([^^]+)\^\^/g, '$1').replace(/__([^_]+)__/g, '$1')
  .replace(/\[\[|\]\]|\{\{|\}\}|\(\(|\)\)|\*\*|\^\^/g, '').replace(/\s+/g, ' ');
