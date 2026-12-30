// What the user chose to ignore, applied to a finished scan, so hiding an item needs no second read of the graph.
import type { GraphPage } from '../../core/src/types.ts';
import type { HealthFinding } from '../../graph-health/src/analyze.ts';
import type { GraphData } from './data.ts';
import { healthScore } from './model.ts';
import type { DuplicateGroup, Mention, MentionTerm, PageSize, TagUse } from './model.ts';

export interface Result {
  data: GraphData; terms: Map<string, MentionTerm>; findings: HealthFinding[]; duplicates: DuplicateGroup[]; tags: TagUse[]; mentions: Mention[]; oversized: PageSize[]; emptyPages: GraphPage[];
  score: number; certain: number; review: number; scannedPages: number; scannedBlocks: number; ms: number;
}

export const ignoreKey = {
  dup: (g: DuplicateGroup) => `dup:${g.key}`,
  finding: (f: HealthFinding) => `${f.kind}:${f.sourceUid ?? f.uid}:${f.target ?? ''}`,
  mention: (m: Mention) => `mention:${m.blockUid}:${m.pageUid}`,
  page: (uid: string) => `page:${uid}`,
};

/** The result without the ignored items, with its score and counts brought up to date. */
export function dropIgnored(r: Result, ignored: ReadonlySet<string>): Result {
  const kept = (p: { uid: string }) => !ignored.has(ignoreKey.page(p.uid));
  const findings = r.findings.filter(f => !ignored.has(ignoreKey.finding(f)) && kept(f));
  const duplicates = r.duplicates.filter(g => !ignored.has(ignoreKey.dup(g)));
  const mentions = r.mentions.filter(m => !ignored.has(ignoreKey.mention(m)));
  const oversized = r.oversized.filter(kept), emptyPages = r.emptyPages.filter(kept);
  const variants = new Set(duplicates.flatMap(g => g.variants.map(v => v.uid)));
  const tags = r.tags.map(t => (t.variantOf && !variants.has(t.uid) ? { ...t, variantOf: undefined } : t));
  const { score, certain, review } = healthScore({ findings, scannedPages: r.scannedPages }, duplicates);
  return { ...r, findings, duplicates, mentions, oversized, emptyPages, tags, score, certain, review: review + mentions.length + oversized.length + emptyPages.length };
}
