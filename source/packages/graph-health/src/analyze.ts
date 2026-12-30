import type { GraphBlock, GraphPage } from '../../core/src/types.ts';
import { extractReferences, looksLikeWord } from '../../knowledge/src/references.ts';

export type FindingKind = 'invalid-block-reference' | 'missing-page-reference' | 'empty-referenced-page' | 'orphan-candidate';
export interface HealthFinding { kind: FindingKind; uid: string; title: string; sourceUid?: string; sourcePage?: string; target?: string; references: number }
export interface HealthOptions { exclusions: string[]; ignoreJournals: boolean; includeOrphans: boolean }
export interface HealthReport { scannedPages: number; scannedBlocks: number; excludedPages: number; findings: HealthFinding[]; generatedAt: string }
export const defaultOptions: HealthOptions = { exclusions: ['roam/*'], ignoreJournals: true, includeOrphans: true };

/** Pages Roam creates for its own markup (task markers, components, the anonymous author). */
export const BUILTIN_PAGES = new Set(['TODO', 'DONE', 'embed', 'table', 'query', 'kanban', 'video', 'youtube', 'iframe', 'pdf', 'mentions', 'word-count', 'slider', 'encrypt', 'diagram', 'calc', 'POMO', 'date', 'Anonymous', 'roam/comments', 'roam/memo']);

export function isJournal(title: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(title) || /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(st|nd|rd|th), \d{4}$/.test(title);
}
export function excluded(title: string, rules: string[]): boolean {
  return rules.some(raw => { const rule = raw.trim(); return rule && (rule.endsWith('*') ? title.startsWith(rule.slice(0, -1)) : title === rule); });
}

function* analyzeSteps(pages: GraphPage[], blocks: GraphBlock[], options: HealthOptions): Generator<number, HealthReport> {
  const byTitle = new Map(pages.map(page => [page.title, page]));
  const existingIds = new Set([...pages.map(page => page.uid), ...blocks.map(block => block.uid)]);
  const byUid = new Map(pages.map(page => [page.uid, page]));
  const blockPage = new Map(blocks.filter(block => block.pageUid).map(block => [block.uid, block.pageUid!]));
  const ignored = new Set(pages.filter(page => BUILTIN_PAGES.has(page.title) || excluded(page.title, options.exclusions) || options.ignoreJournals && isJournal(page.title)).map(page => page.uid));
  const attributePages = new Set<string>();
  // Pages reached by a [[link]], attribute or block ref; a page reached only by #tag is a label and may stay empty.
  const linkedBeyondTags = new Set<string>();
  const content = new Set<string>(), inbound = new Map<string, Set<string>>(), outbound = new Map<string, Set<string>>();
  const findings: HealthFinding[] = [];
  const namespaceParents = new Set(pages.flatMap(page => { const parts = page.title.split('/'); return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/')); }));
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const page = block.pageUid ? byUid.get(block.pageUid) : byTitle.get(block.pageTitle ?? '');
    if (page && block.text.trim()) content.add(page.uid);
    {
      // Exclusions hide findings on those pages, not their genuine graph edges.
      const reportSource = !page || !ignored.has(page.uid);
      const seen = new Set<string>();
      // `name:: value` makes the block an attribute use of page `name`, which is a real inbound link.
      const attribute = /^\s*([^:\n`]+?)::/.exec(block.text)?.[1]?.trim();
      const attributePage = attribute ? byTitle.get(attribute) : undefined;
      if (attributePage && attributePage.uid !== page?.uid) { attributePages.add(attributePage.uid); add(inbound, attributePage.uid, block.uid); if (page) add(outbound, page.uid, attributePage.uid); }
      for (const ref of extractReferences(block.text)) {
        const key = `${ref.kind === 'block' ? 'block' : 'page'}:${ref.value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (ref.kind === 'block') {
          if (!existingIds.has(ref.value) && reportSource && !looksLikeWord(ref.value)) findings.push({ kind: 'invalid-block-reference', uid: block.uid, title: block.text, sourceUid: block.uid, sourcePage: page?.title ?? block.pageTitle, target: ref.value, references: 1 });
          // A block reference also connects its owning page, without interpreting its text as a new link.
          const targetBlock = blockPage.get(ref.value);
          if (page && targetBlock && page.uid !== targetBlock) {
            add(inbound, targetBlock, block.uid); add(outbound, page.uid, targetBlock); linkedBeyondTags.add(targetBlock);
          }
        } else {
          const target = byTitle.get(ref.exact ?? ref.value) ?? byTitle.get(ref.value);
          if (!target) { if(reportSource) findings.push({ kind: 'missing-page-reference', uid: block.uid, title: block.text, sourceUid: block.uid, sourcePage: page?.title ?? block.pageTitle, target: ref.value, references: 1 }); }
          else if (target.uid !== page?.uid) {
            add(inbound, target.uid, block.uid);
            if (ref.kind !== 'tag') linkedBeyondTags.add(target.uid);
            if (page) add(outbound, page.uid, target.uid);
          }
        }
      }
    }
    if (i % 400 === 0) yield Math.round(i / Math.max(1, blocks.length + pages.length) * 100);
  }
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!ignored.has(page.uid)) {
      const count = inbound.get(page.uid)?.size ?? 0;
      if (count && linkedBeyondTags.has(page.uid) && !content.has(page.uid) && !attributePages.has(page.uid)) findings.push({ kind: 'empty-referenced-page', uid: page.uid, title: page.title, references: count });
      if (options.includeOrphans && !count && !(outbound.get(page.uid)?.size) && !namespaceParents.has(page.title)) findings.push({ kind: 'orphan-candidate', uid: page.uid, title: page.title, references: 0 });
    }
    if (i % 400 === 0) yield Math.round((blocks.length + i) / Math.max(1, blocks.length + pages.length) * 100);
  }
  return { scannedPages: pages.length, scannedBlocks: blocks.length, excludedPages: ignored.size, findings, generatedAt: new Date().toISOString() };

  function add(map: Map<string, Set<string>>, key: string, value: string) { const set = map.get(key) ?? new Set<string>(); set.add(value); map.set(key, set); }
}

export function analyzeGraph(pages: GraphPage[], blocks: GraphBlock[], options: HealthOptions = defaultOptions): HealthReport {
  const iterator = analyzeSteps(pages, blocks, options); let result = iterator.next();
  while (!result.done) result = iterator.next();
  return result.value;
}
export async function scanGraph(pages: GraphPage[], blocks: GraphBlock[], options: HealthOptions, signal: AbortSignal, progress: (percent: number) => void): Promise<HealthReport> {
  const iterator = analyzeSteps(pages, blocks, options); let result = iterator.next();
  while (!result.done) {
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    progress(result.value); await new Promise(resolve => setTimeout(resolve, 0)); result = iterator.next();
  }
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
  progress(100); return result.value;
}
