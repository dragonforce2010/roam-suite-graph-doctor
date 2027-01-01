import type { GraphBlock, GraphPage } from '../../core/src/types.ts';

/** `value` is trimmed; `exact` is the title as written, because `[[Meeting ]]` is another page than `[[Meeting]]`. */
export interface Reference { kind: 'page' | 'tag' | 'block'; value: string; exact?: string; start: number; end: number }

/**
 * `((important))`, `((follow-up))`, `((2024-2025))` and `((chapter10))` are prose in double parentheses:
 * words and numbers, joined by - or _. About 3 in 1,000 generated uids look like that too.
 */
export const looksLikeWord = (value: string) => value.length === 9 && value.split(/[-_]/).every(part => /^(?:[A-Za-z][a-z]+|[A-Za-z][a-z]{3,}\d{1,2}|[A-Z]{2,}|\d+(?:st|nd|rd|th)?)$/.test(part));

/** What Roam keeps in a bare `#tag` (checked in Roam against `:block/refs`): `#node.js` and `#node.` are tags of their own. */
export const TAG_CHARS = String.raw`[\p{L}\p{N}\-_/.:'’\\*@]`;
const BARE_TAG = new RegExp(`${TAG_CHARS}+`, 'uy');

/** Preserve offsets while masking code, escaped punctuation and Markdown URL targets. */
export function maskNonReferences(text: string): string {
  // JS offsets, rather than Unicode code points, must agree with RegExp.index.
  const out = text.split('');
  const mask = (start: number, end: number) => { for (let i = start; i < end; i++) if (out[i] !== '\n') out[i] = ' '; };
  const fences = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n/g;
  let fence: RegExpExecArray | null;
  while ((fence = fences.exec(text))) {
    const start = fence.index + fence[1].length;
    const marker = fence[2];
    const closing = new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`, 'gm');
    closing.lastIndex = fences.lastIndex;
    const end = closing.exec(text);
    mask(start, end ? closing.lastIndex : text.length);
    fences.lastIndex = end ? closing.lastIndex : text.length;
  }
  let visible = out.join('');
  const inline = /(`+)([^\n]*?)\1/g;
  let match: RegExpExecArray | null;
  while ((match = inline.exec(visible))) mask(match.index, inline.lastIndex);
  visible = out.join('');
  for (let i = 0; i < visible.length - 1; i++) if (visible[i] === '\\') { mask(i, i + 2); i++; }
  visible = out.join('');
  const targets = /\]\((?:\\.|[^)\n])*\)/g;
  while ((match = targets.exec(visible))) mask(match.index + 2, targets.lastIndex - 1);
  return out.join('');
}

/** Roam titles are case-sensitive; hashtag syntax is distinct from a plain page link. */
export function extractReferences(text: string): Reference[] {
  const visible = maskNonReferences(text);
  const refs: Reference[] = [];
  // Roam starts a tag after any character, except in an address or a formula.
  let closed: [number, number][] | undefined;
  const inClosed = (at: number) => (closed ??= [...visible.matchAll(/\$\$[\s\S]*?\$\$|(?:https?:\/\/|www\.)\S+/g)].map((m): [number, number] => [m.index!, m.index! + m[0].length])).some(([a, z]) => at >= a && at < z);
  for (let i = 0; i < visible.length;) {
    const hash = visible[i] === '#' && (i === 0 || /[\s([{"',;:]/.test(visible[i - 1]) || !inClosed(i));
    const begin = hash ? i + 1 : i;
    if (visible.startsWith('[[', begin)) {
      let depth = 1, cursor = begin + 2;
      for (; cursor < visible.length && depth; cursor++) {
        if (visible.startsWith('[[', cursor)) { depth++; cursor++; }
        else if (visible.startsWith(']]', cursor)) { depth--; cursor++; }
      }
      if (depth === 0) {
        const exact = text.slice(begin + 2, cursor - 2), value = exact.trim();
        if (value) refs.push({ kind: hash ? 'tag' : 'page', value, ...(exact === value ? {} : { exact }), start: i, end: cursor });
        i = cursor; continue;
      }
    }
    if (visible.startsWith('((', i)) {
      const end = visible.indexOf('))', i + 2);
      if (end >= 0) {
        const value = visible.slice(i + 2, end).trim();
        if (/^[a-zA-Z0-9_-]{9}$/.test(value) || /^[0-9a-fA-F-]{36}$/.test(value)) {
          refs.push({ kind: 'block', value, start: i, end: end + 2 }); i = end + 2; continue;
        }
      }
    }
    if (hash) {
      BARE_TAG.lastIndex = i + 1;
      const tag = BARE_TAG.exec(text)?.[0];
      if (tag) { refs.push({ kind: 'tag', value: tag, start: i, end: i + 1 + tag.length }); i += tag.length + 1; continue; }
    }
    i++;
  }
  return refs;
}

export interface TagUsage { title: string; pageUid?: string; count: number; occurrences: number; blocks: GraphBlock[] }
export function buildTagIndex(blocks: GraphBlock[], pages: GraphPage[]): TagUsage[] {
  const byTitle = new Map(pages.map(page => [page.title, page.uid]));
  const entries = new Map<string, TagUsage>();
  for (const block of blocks) {
    const found = new Set<string>();
    for (const ref of extractReferences(block.text)) if (ref.kind === 'tag') {
      let entry = entries.get(ref.value);
      if (!entry) { entry = { title: ref.value, pageUid: byTitle.get(ref.value), count: 0, occurrences: 0, blocks: [] }; entries.set(ref.value, entry); }
      entry.occurrences++;
      if (!found.has(ref.value)) { entry.count++; entry.blocks.push(block); found.add(ref.value); }
    }
  }
  return [...entries.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

export async function indexTags(blocks: GraphBlock[], pages: GraphPage[], signal: AbortSignal, progress: (done: number) => void): Promise<TagUsage[]> {
  const entries = new Map<string, TagUsage>();
  for (let offset = 0; offset < blocks.length; offset += 400) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    for (const part of buildTagIndex(blocks.slice(offset, offset + 400), pages)) {
      const existing = entries.get(part.title);
      if (existing) { existing.count += part.count; existing.occurrences += part.occurrences; existing.blocks.push(...part.blocks); }
      else entries.set(part.title, part);
    }
    progress(Math.min(offset + 400, blocks.length)); await new Promise(resolve => setTimeout(resolve, 0));
  }
  return [...entries.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

export function plainReferenceText(text: string, blocks: ReadonlyMap<string, GraphBlock>, depth = 0, seen = new Set<string>()): string {
  let result = '', cursor = 0;
  for (const ref of extractReferences(text)) {
    result += text.slice(cursor, ref.start);
    if (ref.kind === 'block') {
      const block = blocks.get(ref.value);
      result += block && depth < 5 && !seen.has(ref.value)
        ? plainReferenceText(block.text, blocks, depth + 1, new Set([...seen, ref.value]))
        : `((${ref.value}))`;
    } else result += (ref.kind === 'tag' ? '#' : '') + ref.value;
    cursor = ref.end;
  }
  return result + text.slice(cursor);
}

/** A Roam task macro (`{{[[TODO]]}}`, `{{[[DONE]]}}`, `{{TODO}}`, `{{DONE}}`) at the start of `text`. */
export function taskMarker(text: string): { done: boolean; length: number } | null {
  const match = /^\{\{(?:\[\[(TODO|DONE)\]\]|(TODO|DONE))\}\}/.exec(text);
  return match ? { done: (match[1] ?? match[2]) === 'DONE', length: match[0].length } : null;
}
