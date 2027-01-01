import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Classes, Icon, InputGroup, Menu, MenuItem, Popover, Position, ProgressBar, Switch, Tab, Tag } from '@blueprintjs/core';
import type { Ctx } from '../../core/src/v2/runtime.tsx';
import { ChangeLine, Chip, Empty, Keys, Tabs } from '../../core/src/v2/ui.tsx';
import { blockCount, CONFIRM_THRESHOLD, plural } from '../../core/src/v2/model.ts';
import type { Change } from '../../core/src/v2/model.ts';
import { defaultOptions, excluded, scanGraph } from '../../graph-health/src/analyze.ts';
import type { HealthFinding, HealthOptions } from '../../graph-health/src/analyze.ts';
import { duplicateGroups, emptyUnreferenced, referencingBlocks, mentionTerms, mergeChanges, oversizedPages, pushHistory, readable, referenceIndex, snippetParts, tagInventory, unlinkedMentions } from './model.ts';
import type { DuplicateGroup, HistoryEntry, Mention, PageSize } from './model.ts';
import { dropIgnored, ignoreKey } from './ignore.ts';
import type { Result } from './ignore.ts';
import { loadGraph } from './data.ts';
import { leftContent, liveBrokenRefs, liveMentions, liveMerge } from './live.ts';

const BPMenuItem = MenuItem as unknown as React.ComponentType<any>;
const BPPopover = Popover as unknown as React.ComponentType<any>;
const BPMenu = Menu as unknown as React.ComponentType<any>;

export const PROTECTED_RULES = defaultOptions.exclusions;
export interface Summary { score: number; certain: number; review: number; at: number }
export interface DoctorOptions extends HealthOptions {
  listEmptyPages: boolean; spellingGuard: boolean;
  /** Undefined until the user decides: then the check runs unless the graph is large. */
  dailyCheck?: boolean;
}
export const LARGE_GRAPH_PAGES = 5000;
export const pageCount = (ctx: Ctx): number => ctx.api.q('[:find (count ?p) . :where [?p :node/title]]') ?? 0;
export const readOptions = (ctx: Ctx): DoctorOptions => {
  const o = ctx.settings.get<Partial<DoctorOptions>>('options', {});
  const extra = (o.exclusions ?? []).filter(r => !PROTECTED_RULES.includes(r));
  return { exclusions: [...PROTECTED_RULES, ...extra], ignoreJournals: o.ignoreJournals ?? true, includeOrphans: o.includeOrphans ?? true, listEmptyPages: o.listEmptyPages ?? false, spellingGuard: o.spellingGuard ?? true, dailyCheck: o.dailyCheck };
};

/** The last scan, shared with page chips and the spelling guard. */
export let lastResult: Result | null = null;
export const clearResult = () => { lastResult = null; };

const ignoredKeys = (ctx: Ctx) => new Set(ctx.settings.get<string[]>('ignored', []));
export async function diagnose(ctx: Ctx, signal: AbortSignal, progress: (p: number) => void): Promise<Result> {
  const started = performance.now();
  const stop = () => { if (signal.aborted || ctx.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  const data = await loadGraph(ctx.api);
  stop();
  const options = readOptions(ctx);
  const isIgnoredTitle = ignoredTitles(ctx);
  const report = await scanGraph(data.pages, data.blocks, options, signal, p => progress(10 + p * 0.75));
  stop();
  const duplicates = duplicateGroups(data.pages, data.refCount, isIgnoredTitle);
  progress(88);
  const terms = mentionTerms(data.pages, data.blocks, data.refCount, isIgnoredTitle);
  const result = dropIgnored({
    data, terms, findings: report.findings, duplicates, tags: tagInventory(data.blocks, data.pages, duplicates),
    mentions: unlinkedMentions(data.blocks.filter(b => !isIgnoredTitle(b.pageTitle ?? '')), terms), oversized: oversizedPages(data.pages, data.blocks),
    emptyPages: options.listEmptyPages ? emptyUnreferenced(data.pages, data.blocks, data.refCount, isIgnoredTitle) : [],
    score: 0, certain: 0, review: 0, scannedPages: report.scannedPages, scannedBlocks: report.scannedBlocks, ms: Math.round(performance.now() - started),
  }, ignoredKeys(ctx));
  stop();
  return publish(ctx, result, stop);
}

/** Saves the score and tells the badge, the page chips and the spelling guard about a new result. */
async function publish(ctx: Ctx, result: Result, stop: () => void): Promise<Result> {
  const { score, certain, review } = result, summary: Summary = { score, certain, review, at: Date.now() };
  await ctx.settings.set('summary', summary);
  await ctx.settings.set('history', pushHistory(ctx.settings.get<HistoryEntry[]>('history', []), { at: summary.at, score, certain }));
  stop();
  lastResult = result;
  document.dispatchEvent(new CustomEvent('rgd:summary', { detail: summary }));
  document.dispatchEvent(new CustomEvent('rgd:result'));
  return result;
}

/** Records fixes for the "fixed this week" line. */
async function countFix(ctx: Ctx, n: number) {
  await ctx.settings.set('fixes', [...ctx.settings.get<{ at: number; n: number }[]>('fixes', []).filter(f => f.at > Date.now() - 60 * 86_400_000), { at: Date.now(), n }]);
}
const fixedThisWeek = (ctx: Ctx) => ctx.settings.get<{ at: number; n: number }[]>('fixes', []).filter(f => f.at > Date.now() - 7 * 86_400_000).reduce((s, f) => s + f.n, 0);

async function ignore(ctx: Ctx, ...keys: string[]) { await ctx.settings.set('ignored', [...new Set([...ignoredKeys(ctx), ...keys])]); }
/** Pages the user (or the built-in rule) excludes; blocks on them are neither reported nor changed. */
export const ignoredTitles = (ctx: Ctx) => { const { exclusions } = readOptions(ctx); return (title: string) => excluded(title, exclusions); };
/** Preview, apply, count what was really fixed, then rescan (also when the problem turned out to be gone). */
async function reviewFix(ctx: Ctx, label: string, changes: Change[], fixes: number, rescan: () => void, warning?: string) {
  const rec = await ctx.writes.review(label, changes, warning);
  if (rec?.changes.length) await countFix(ctx, Math.min(fixes, rec.changes.length));
  if (rec || !changes.length) rescan();
}

/** Said before a merge: a variant with content of its own is not deleted, but loses its references. */
export function contentWarning(ctx: Ctx, group: DuplicateGroup): string | undefined {
  const titles = leftContent(ctx.api, group);
  if (!titles.length) return undefined;
  return ctx.t(`${titles.map(x => `“${x}”`).join('、')}页面上有自己的内容。引用会改为指向“${group.canonical.title}”，内容仍留在原页面，之后可能没有链接指向它。`,
    `${titles.map(x => `“${x}”`).join(', ')} ${titles.length === 1 ? 'has content of its own. It stays on that page' : 'have content of their own. It stays on those pages'}, possibly without backlinks, because the references move to “${group.canonical.title}”.`);
}

const open = (ctx: Ctx, uid: string, sidebar = false) => ctx.navigate(uid, sidebar);

function Link({ ctx, uid, children, muted }: { ctx: Ctx; uid: string; children: React.ReactNode; muted?: boolean }) {
  return <a className={`rgd-link${muted ? ' is-muted' : ''}`} href="#" onClick={e => { e.preventDefault(); void open(ctx, uid, e.shiftKey); }} title={ctx.t('点击打开，Shift+点击在侧栏打开', 'Click to open, Shift+click for the sidebar')}>{children}</a>;
}

/** Block text without raw markup: references as soft chips, the broken one clearly marked. */
export function Snippet({ ctx, text, broken, limit = 180 }: { ctx: Ctx; text: string; broken?: string; limit?: number }) {
  let budget = limit;
  return <span className="rgd-snippet">{snippetParts(text.split('\n')[0], broken).map((p, i) => {
    if (budget <= 0) return null;
    const take = (s: string) => { const out = s.length > budget ? `${s.slice(0, budget)}…` : s; budget -= s.length; return out; };
    switch (p.kind) {
      case 'text': return <span key={i}>{take(p.text)}</span>;
      case 'bold': return <strong key={i}>{take(p.text)}</strong>;
      case 'page': return <span key={i} className="rgd-ref">{take(p.text)}</span>;
      case 'tag': return <span key={i} className="rgd-tag">#{take(p.text)}</span>;
      case 'task': budget -= 2; return <span key={i} className="rgd-task">{p.text === 'DONE' ? '☑' : '☐'}</span>;
      case 'block': budget -= 6; return <span key={i} className="rgd-bref"><Icon icon="link" iconSize={10} />{ctx.t('块引用', 'block ref')}</span>;
      case 'broken': budget -= 8; return <span key={i} className="rgd-broken" title={`((${p.text}))`}><Icon icon="disable" iconSize={10} />{ctx.t('已删除的块', 'deleted block')}</span>;
    }
  })}</span>;
}

function ScoreRing({ score, t }: { score: number | null; t: Ctx['t'] }) {
  const r = 34, c = 2 * Math.PI * r, v = score ?? 0;
  const tier = score === null ? '' : score >= 90 ? 'good' : score >= 70 ? 'fair' : 'poor';
  return (
    <div className={`rgd-ring ${tier}`} role="img" aria-label={t(`健康分 ${score ?? '—'}`, `Health score ${score ?? '—'}`)}>
      <svg viewBox="0 0 84 84" width="84" height="84"><circle cx="42" cy="42" r={r} className="rgd-ring-track" /><circle cx="42" cy="42" r={r} className="rgd-ring-value" strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 42 42)" /></svg>
      <span className="rgd-ring-score">{score ?? '—'}</span>
    </div>
  );
}

function Trend({ ctx }: { ctx: Ctx }) {
  const history = ctx.settings.get<HistoryEntry[]>('history', []).filter(h => h.at > Date.now() - 56 * 86_400_000);
  const fixed = fixedThisWeek(ctx);
  if (history.length < 2 && !fixed) return null;
  const W = 132, H = 36, min = Math.min(...history.map(h => h.score), 100) - 2, max = 100;
  const x0 = history[0]?.at ?? 0, x1 = history[history.length - 1]?.at ?? 1;
  const pts = history.map(h => [((h.at - x0) / Math.max(1, x1 - x0)) * W, H - ((h.score - min) / Math.max(1, max - min)) * (H - 4) - 2]);
  const delta = history.length > 1 ? history[history.length - 1].score - history[0].score : 0;
  return (
    <div className="rgd-trend" title={ctx.t('近 8 周健康分', 'Health score, last 8 weeks')}>
      {history.length > 1 && <svg width={W} height={H} className="rgd-spark"><path className="rgd-spark-area" d={`M0,${H} L${pts.map(p => p.join(',')).join(' L')} L${W},${H} Z`} /><polyline points={pts.map(p => p.join(',')).join(' ')} /></svg>}
      <div className="rgd-trend-meta">
        {history.length > 1 && <span className={delta >= 0 ? 'is-up' : 'is-down'}>{delta >= 0 ? '↑' : '↓'} {Math.abs(delta)} {ctx.t('分 · 8 周', 'pts · 8 wk')}</span>}
        {fixed > 0 && <span>{ctx.t(`本周修复 ${fixed} 处`, `${fixed} fixed this week`)}</span>}
      </div>
    </div>
  );
}

function Section({ icon, tone, title, count, hint, actions, children }: { icon: string; tone: 'danger' | 'warning' | 'neutral'; title: string; count: number; hint: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const [openState, setOpen] = useState(count <= 25);
  return (
    <section className={`rgd-section rs2-in is-${tone}`}>
      <header className="rgd-section-head" onClick={() => setOpen(!openState)} role="button" aria-expanded={openState}>
        <span className="rgd-section-icon"><Icon icon={icon as any} iconSize={14} /></span>
        <span className="rgd-section-title"><strong>{title}</strong><span className="rgd-count">{count}</span><span className="rgd-hint">{hint}</span></span>
        <span className="rgd-actions" onClick={e => e.stopPropagation()}>{actions}</span>
        <Icon icon={openState ? 'chevron-up' : 'chevron-down'} className="rgd-chevron" />
      </header>
      {openState && <div className="rgd-section-body">{children}</div>}
    </section>
  );
}

function Row({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return <div className="rgd-row"><div className="rgd-row-main">{children}</div>{actions && <div className="rgd-row-actions">{actions}</div>}</div>;
}

const RowButton = ({ icon, label, onClick, intent }: { icon: string; label: string; onClick(): void; intent?: 'primary' }) => <Button small minimal={intent !== 'primary'} intent={intent} icon={icon as any} onClick={onClick}>{label}</Button>;

type Hide = (...keys: string[]) => void;
function Duplicates({ ctx, result, rescan, hide }: { ctx: Ctx; result: Result; rescan(): void; hide: Hide }) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  return <>{result.duplicates.map(group => {
    const all = [group.canonical, ...group.variants];
    const target = all.find(p => p.title === (choice[group.key] ?? group.canonical.title))!;
    const merged = { ...group, canonical: target, variants: all.filter(p => p !== target) };
    return (
      <Row key={group.key} actions={<>
        <RowButton icon="eye-off" label={ctx.t('忽略', 'Ignore')} onClick={() => hide(ignoreKey.dup(group))} />
        <RowButton intent="primary" icon="git-merge" label={ctx.t(`统一为“${target.title}”`, `Use “${target.title}”`)} onClick={async () => {
          await reviewFix(ctx, ctx.t(`统一为“${target.title}”`, `Use “${target.title}” everywhere`), liveMerge(ctx.api, merged, ignoredTitles(ctx)), merged.variants.length, rescan, contentWarning(ctx, merged));
        }} />
      </>}>
        <span className="rgd-pick-label">{ctx.t('保留', 'Keep')}</span>
        {all.map(p => (
          <button type="button" key={p.uid} className={`rgd-variant${p === target ? ' is-target' : ''}`} onClick={() => setChoice({ ...choice, [group.key]: p.title })} title={ctx.t('点击选为要保留的写法', 'Click to keep this spelling')}>
            {p === target && <Icon icon="tick" iconSize={11} />}{p.title}<span className="rgd-variant-n">{group.references[p.title] ?? 0}</span>
          </button>
        ))}
      </Row>
    );
  })}</>;
}

function Findings({ ctx, items, kind, hide, fix }: { ctx: Ctx; items: HealthFinding[]; kind: 'block' | 'page'; hide: Hide; fix?(f: HealthFinding): Promise<void> }) {
  const [filter, setFilter] = useState('');
  const shown = items.filter(f => !filter || `${f.title} ${f.sourcePage ?? ''} ${f.target ?? ''}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 300);
  return <>
    {items.length > 8 && <InputGroup leftIcon="search" small placeholder={ctx.t('筛选', 'Filter')} value={filter} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)} className="rgd-filter" />}
    {shown.map((f, i) => (
      <Row key={`${f.uid}-${f.target ?? ''}-${i}`} actions={<>
        <RowButton icon="eye-off" label={ctx.t('忽略', 'Ignore')} onClick={() => hide(kind === 'page' ? ignoreKey.page(f.uid) : ignoreKey.finding(f))} />
        {fix && <RowButton intent="primary" icon="eraser" label={ctx.t('移除', 'Remove')} onClick={() => void fix(f)} />}
      </>}>
        {kind === 'block'
          ? <><Link ctx={ctx} uid={f.sourceUid ?? f.uid} muted>{f.sourcePage ?? ctx.t('块', 'Block')}</Link><Snippet ctx={ctx} text={f.title} broken={f.kind === 'invalid-block-reference' ? f.target : undefined} />{f.kind === 'missing-page-reference' && <Tag minimal intent="danger" className="rgd-missing">[[{f.target}]]</Tag>}</>
          : <><Link ctx={ctx} uid={f.uid}>{f.title}</Link><span className="rgd-meta">{ctx.t(`引用 ${f.references} 次`, plural(f.references, 'reference', 'references'))}</span></>}
      </Row>
    ))}
  </>;
}

function Mentions({ ctx, result, rescan, hide }: { ctx: Ctx; result: Result; rescan(): void; hide: Hide }) {
  const byPage = useMemo(() => { const m = new Map<string, Mention[]>(); for (const x of result.mentions) m.set(x.title, [...(m.get(x.title) ?? []), x]); return [...m].sort((a, b) => b[1].length - a[1].length); }, [result]);
  return <>{byPage.slice(0, 100).map(([title, list]) => (
    <Row key={title} actions={<>
      <RowButton icon="eye-off" label={ctx.t('忽略', 'Ignore')} onClick={() => hide(...list.map(ignoreKey.mention))} />
      <RowButton intent="primary" icon="link" label={ctx.t('预览并链接', 'Review & link')} onClick={() => void reviewFix(ctx, ctx.t(`把提及链接到 [[${title}]]`, `Link mentions to [[${title}]]`), liveMentions(ctx.api, list, result.terms), list.length, rescan)} />
    </>}>
      <Link ctx={ctx} uid={list[0].pageUid}>{title}</Link>
      <span className="rgd-meta">{ctx.t(`${list.length} 处未链接`, plural(list.length, 'unlinked mention', 'unlinked mentions'))}</span>
      <span className="rgd-quote">“{list[0].start > 40 ? '…' : ''}{readable(list[0].before.slice(Math.max(0, list[0].start - 40), list[0].start))}<mark>{list[0].text}</mark>{readable(list[0].before.slice(list[0].end, list[0].end + 50))}{list[0].end + 50 < list[0].before.length ? '…' : ''}”</span>
    </Row>
  ))}</>;
}

function Pages({ ctx, items, hide, meta, remove }: { ctx: Ctx; items: { uid: string; title: string }[]; hide: Hide; meta(p: any): string; remove?(p: { uid: string; title: string }): Promise<void> }) {
  return <>{items.slice(0, 300).map(p => (
    <Row key={p.uid} actions={<>
      <RowButton icon="eye-off" label={ctx.t('忽略', 'Ignore')} onClick={() => hide(ignoreKey.page(p.uid))} />
      {remove && <RowButton intent="primary" icon="trash" label={ctx.t('删除', 'Delete')} onClick={() => void remove(p)} />}
    </>}><Link ctx={ctx} uid={p.uid}>{p.title}</Link><span className="rgd-meta">{meta(p)}</span></Row>
  ))}</>;
}

function Tags({ ctx, result, rescan }: { ctx: Ctx; result: Result; rescan(): void }) {
  const [filter, setFilter] = useState('');
  const rows = result.tags.filter(t => !filter || t.title.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  const max = Math.max(1, ...result.tags.map(t => t.uses));
  return <>
    <InputGroup leftIcon="search" placeholder={ctx.t('搜索标签', 'Search tags')} value={filter} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)} className="rgd-filter" />
    <div className="rgd-tags">{rows.map(t => (
      <div className="rgd-tag-row" key={t.uid}>
        <Link ctx={ctx} uid={t.uid}>#{t.title}</Link>
        <span className="rgd-bar"><span style={{ width: `${(t.uses / max) * 100}%` }} /></span>
        <span className="rgd-meta">{ctx.t(`${t.uses} 个块`, plural(t.uses, 'block', 'blocks'))}</span>
        <span className="rgd-tag-fix">{t.variantOf && <Button small minimal intent="warning" icon="git-merge" onClick={async () => {
          const group = result.duplicates.find(g => g.canonical.title === t.variantOf); if (!group) return;
          const one = { ...group, variants: group.variants.filter(v => v.title === t.title) };
          await reviewFix(ctx, ctx.t(`把 #${t.title} 改为 #${t.variantOf}`, `Replace #${t.title} with #${t.variantOf}`), liveMerge(ctx.api, one, ignoredTitles(ctx)), 1, rescan, contentWarning(ctx, one));
        }}>{ctx.t(`改为 #${t.variantOf}`, `Use #${t.variantOf}`)}</Button>}</span>
      </div>
    ))}</div>
  </>;
}

function ChangeLog({ ctx, rescan }: { ctx: Ctx; rescan(): void }) {
  const [busy, setBusy] = useState('');
  const log = ctx.writes.log();
  if (!log.length) return <Empty icon="history" title={ctx.t('还没有修改记录', 'No changes yet')}><p>{ctx.t('通过图谱医生应用的每次修复都会记录在这里，可随时撤销。', 'Every fix applied by Graph Doctor is listed here and can be undone.')}</p></Empty>;
  return <div className="rgd-log">{log.map(r => (
    <Row key={r.id} actions={<Button small icon="undo" loading={busy === r.id} disabled={!!busy} onClick={async () => {
      setBusy(r.id);
      try {
        const { undone, conflicts } = await ctx.writes.undo(r.id);
        ctx.toast(conflicts ? ctx.t(`已撤销 ${undone} 项；${conflicts} 个块之后又被编辑过，未改动。`, `Undid ${undone}; ${conflicts} blocks were edited since and were left as they are.`) : ctx.t(`已撤销 ${undone} 项。`, `Undid ${plural(undone, 'change', 'changes')}.`), conflicts ? 'warning' : 'success');
      } catch (e) {
        ctx.toast(ctx.t(`没能全部撤销：${e instanceof Error ? e.message : String(e)}。未撤销的部分仍在记录里。`, `Could not undo everything: ${e instanceof Error ? e.message : String(e)}. What is left stays in the log.`), 'danger');
      } finally { setBusy(''); rescan(); } // an undo that stopped halfway changed the graph too
    }}>{ctx.t('撤销', 'Undo')}</Button>}>
      <strong className="rgd-log-label">{r.label}</strong><span className="rgd-meta">{new Date(r.at).toLocaleString()} · {ctx.t(`${r.changes.length} 项`, plural(r.changes.length, 'change', 'changes'))}</span>
    </Row>
  ))}</div>;
}

// ---- Review queue: one fix at a time, previewed inline, keyboard driven ----
/** `build` reads the graph when the item is shown: an earlier fix may have changed the same block. */
interface QueueItem { key: string; ignores: string[]; kind: string; where: string; whereUid?: string; label: string; build(): Change[]; warning?(): string | undefined; fixes: number }

/** One index per scan: the button's count and the queue ask for it, and ignoring an item keeps the blocks. */
const indexes = new WeakMap<object, ReturnType<typeof referenceIndex>>();
const blocksFor = (r: Result, g: DuplicateGroup) => { let index = indexes.get(r.data.blocks); if (!index) indexes.set(r.data.blocks, index = referenceIndex(r.data.blocks)); return index(g); };

export function queueItems(ctx: Ctx, r: Result): QueueItem[] {
  const items: QueueItem[] = [], skip = ignoredTitles(ctx);
  for (const g of r.duplicates) if (mergeChanges(g, blocksFor(r, g), skip).length) items.push({ key: ignoreKey.dup(g), ignores: [ignoreKey.dup(g)], kind: ctx.t('重复写法', 'Duplicate spelling'), where: [g.canonical, ...g.variants].map(p => p.title).join(' · '), whereUid: g.canonical.uid, label: ctx.t(`统一为“${g.canonical.title}”`, `Use “${g.canonical.title}” everywhere`), build: () => liveMerge(ctx.api, g, skip), warning: () => contentWarning(ctx, g), fixes: g.variants.length });
  const brokenByBlock = new Map<string, HealthFinding[]>();
  for (const f of r.findings.filter(f => f.kind === 'invalid-block-reference')) brokenByBlock.set(f.sourceUid ?? f.uid, [...(brokenByBlock.get(f.sourceUid ?? f.uid) ?? []), f]);
  for (const [uid, list] of brokenByBlock) items.push({ key: ignoreKey.finding(list[0]), ignores: list.map(ignoreKey.finding), kind: ctx.t('失效块引用', 'Broken block reference'), where: list[0].sourcePage ?? '', whereUid: uid, label: ctx.t('移除失效块引用', 'Remove broken block references'), build: () => liveBrokenRefs(ctx.api, list.map(f => ({ uid, target: f.target! }))), fixes: list.length });
  const mentionsByBlock = new Map<string, Mention[]>();
  for (const m of r.mentions) mentionsByBlock.set(`${m.blockUid}`, [...(mentionsByBlock.get(m.blockUid) ?? []), m]);
  for (const [, list] of mentionsByBlock) items.push({ key: ignoreKey.mention(list[0]), ignores: list.map(ignoreKey.mention), kind: ctx.t('未链接提及', 'Unlinked mention'), where: list.map(m => m.title).join(' · '), whereUid: list[0].blockUid, label: ctx.t('加上链接', 'Add links'), build: () => liveMentions(ctx.api, list, r.terms), fixes: list.length });
  for (const p of r.emptyPages) items.push({ key: ignoreKey.page(p.uid), ignores: [ignoreKey.page(p.uid)], kind: ctx.t('空且无引用的页面', 'Empty, unreferenced page'), where: p.title, label: ctx.t(`删除空页面“${p.title}”`, `Delete empty page “${p.title}”`), build: () => (ctx.api.pull('[:block/uid]', [':block/uid', p.uid]) ? [{ kind: 'delete-page', uid: p.uid, title: p.title }] : []), fixes: 1 });
  return items;
}

const QUEUE_SHOWN = 8;
interface Outcome { state: 'fixed' | 'skipped' | 'ignored'; changes: Change[] }

function Queue({ ctx, result, onExit }: { ctx: Ctx; result: Result; onExit(): void }) {
  const items = useMemo(() => queueItems(ctx, result), [result]);
  const [i, setI] = useState(0);
  const [done, setDone] = useState<Record<string, Outcome>>({});
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const working = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  const item = items[i];
  const outcome = item && done[item.key];
  const changes = useMemo(() => (item ? outcome?.changes ?? item.build() : []), [item, outcome, version]);
  const warning = useMemo(() => (item && !outcome && changes.length ? item.warning?.() : undefined), [item, outcome, changes]);
  // More than the card shows, or a lot of blocks: the full preview opens before anything is written.
  const needsReview = changes.length > QUEUE_SHOWN || blockCount(changes) > CONFIRM_THRESHOLD;
  const next = () => setI(x => Math.min(items.length, x + 1));
  const finish = (state: Outcome['state'], shown = changes) => { setDone(d => ({ ...d, [item.key]: { state, changes: shown } })); next(); };
  const act = async (key: string) => {
    if (working.current) return;
    if (key === 'Escape') return onExit();
    if (key === 'j' || key === 'ArrowDown') return setI(x => Math.min(items.length - 1, x + 1));
    if (key === 'k' || key === 'ArrowUp') return setI(x => Math.max(0, x - 1));
    if (!item) return;
    if (key === 'o') { if (item.whereUid) void ctx.navigate(item.whereUid, true); return; }
    if (outcome?.state === 'fixed') return;
    if (key === 's') return finish('skipped');
    if (key !== 'i' && (key !== 'a' || !changes.length)) return;
    working.current = true; setBusy(true);
    try {
      if (key === 'i') { await ignore(ctx, ...item.ignores); finish('ignored'); return; }
      const rec = needsReview ? await ctx.writes.review(item.label, changes, warning) : await ctx.writes.apply(item.label, changes);
      if (!rec) return;
      if (rec.changes.length) await countFix(ctx, Math.min(item.fixes, rec.changes.length));
      if (!rec.skipped.length) { finish('fixed', rec.changes); return; }
      setVersion(v => v + 1);
      if (!needsReview) ctx.toast(ctx.t(`${rec.skipped.length} 项刚刚有变化，没有改动。预览已更新。`, `${plural(rec.skipped.length, 'change was', 'changes were')} not applied because the text changed. The preview is up to date now.`), 'warning');
    } catch (e) { ctx.toast(String(e instanceof Error ? e.message : e), 'danger'); }
    finally { working.current = false; setBusy(false); box.current?.focus(); }
  };
  const fixed = Object.values(done).filter(v => v.state === 'fixed').length;
  return (
    <div className="rgd-queue rs2-in" ref={box} tabIndex={0} onKeyDown={e => {
      // ⌘A, Ctrl+S and the like belong to the browser; a held key moves through the list but never applies twice.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (e.repeat && ['a', 's', 'i', 'o'].includes(k)) { e.preventDefault(); return; }
      if (['a', 's', 'i', 'o', 'j', 'k', 'ArrowDown', 'ArrowUp', 'Escape'].includes(k)) { e.preventDefault(); void act(k); }
    }}>
      <div className="rgd-queue-head">
        <Button minimal icon="arrow-left" onClick={onExit}>{ctx.t('返回列表', 'Back to the list')}</Button>
        <span className="rgd-queue-progress"><span style={{ width: `${(Math.min(i, items.length) / Math.max(1, items.length)) * 100}%` }} /></span>
        <span className="rgd-meta">{Math.min(i + 1, items.length)} / {items.length} · {ctx.t(`已修复 ${fixed}`, `${fixed} fixed`)}</span>
      </div>
      {item ? (
        <div className="rgd-queue-card" key={item.key}>
          <div className="rgd-queue-kind">{item.kind}{outcome && <Tag minimal round intent={outcome.state === 'fixed' ? 'success' : 'none'}>{outcome.state === 'fixed' ? ctx.t('已修复', 'Fixed') : outcome.state === 'ignored' ? ctx.t('已忽略', 'Ignored') : ctx.t('已跳过', 'Skipped')}</Tag>}</div>
          <h3 className="rgd-queue-where">{item.where}</h3>
          {warning && <p className="rs2-warning"><Icon icon="warning-sign" iconSize={12} />{warning}</p>}
          <div className="rgd-queue-diff">
            {changes.slice(0, QUEUE_SHOWN).map((c, n) => <ChangeLine key={n} change={c} t={ctx.t} />)}
            {!changes.length && <p className="rgd-meta">{ctx.t('这里已经没有需要修改的内容了，可能刚被别的修复处理过。', 'Nothing left to change here; another fix or edit already took care of it.')}</p>}
            {needsReview && !outcome && <p className="rgd-meta">{changes.length > QUEUE_SHOWN ? ctx.t(`另有 ${changes.length - QUEUE_SHOWN} 项。应用前会显示完整预览。`, `${changes.length - QUEUE_SHOWN} more. The full preview opens before anything changes.`) : ctx.t('应用前会显示完整预览。', 'The full preview opens before anything changes.')}</p>}
          </div>
          <div className="rgd-queue-actions">
            <Button intent="primary" icon="tick" loading={busy} disabled={!!outcome || !changes.length} onClick={() => void act('a')}>{needsReview ? ctx.t('预览全部…', 'Review all…') : ctx.t('应用', 'Apply')} <Keys keys="A" /></Button>
            <Button onClick={() => void act('s')}>{ctx.t('跳过', 'Skip')} <Keys keys="S" /></Button>
            <Button minimal onClick={() => void act('i')}>{ctx.t('忽略', 'Ignore')} <Keys keys="I" /></Button>
            {item.whereUid && <Button minimal onClick={() => void act('o')}>{ctx.t('在侧栏查看', 'Open in sidebar')} <Keys keys="O" /></Button>}
            <span className="rgd-queue-nav"><Keys keys="J K" /> {ctx.t('上一条 / 下一条', 'next / previous')}</span>
          </div>
        </div>
      ) : (
        <Empty icon="tick-circle" title={ctx.t('全部处理完了', 'All done')}><p>{ctx.t(`本轮修复 ${fixed} 项。每一项都能在“修改记录”里撤销。`, `${plural(fixed, 'fix', 'fixes')} this round. Each one can be undone from the change log.`)}</p><Button intent="primary" onClick={onExit}>{ctx.t('返回并重新扫描', 'Back and rescan')}</Button></Empty>
      )}
    </div>
  );
}

export const SAMPLE_TITLE = 'Graph Doctor Sample';
export const SAMPLE_EXTRA = ['Sample Interview', 'sample interviews'];
/** Opens the sample page, then rescans so its problems show up as page chips right away. */
export async function trySample(ctx: Ctx) { await ctx.sample(SAMPLE_TITLE, sampleBlocks, SAMPLE_EXTRA); await new Promise(r => setTimeout(r, 800)); await diagnose(ctx, ctx.signal, () => {}); }
export const sampleBlocks = [
  'This sample page is fictional. The chips under the title show what Graph Doctor found; click one to preview the fix. Remove the sample from Graph Doctor settings.',
  'Notes from the [[Sample Interview]] with Ana: onboarding felt long.',
  'Follow-up questions for the [[sample interviews]] round.',
  'Ana wants a shorter tour; plan the next sample interview with Leo.',
  'The summary lived in ((rGdsAmpl1)) — that block was deleted.',
];

export function DoctorView({ ctx, args }: { ctx: Ctx; args: unknown[] }) {
  const t = ctx.t;
  const scope = typeof args[0] === 'string' ? args[0] as string : '';
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scan = async () => {
    abort.current?.abort(); const c = new AbortController(); abort.current = c;
    setProgress(0); setError('');
    try { setResult(await diagnose(ctx, c.signal, setProgress)); }
    catch (e) { if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : String(e)); }
    finally { if (abort.current === c) setProgress(null); }
  };
  useEffect(() => { void scan(); return () => abort.current?.abort(); }, []);
  const scoped = useMemo(() => {
    if (!result || !scope) return result;
    const inScope = (f: HealthFinding) => f.sourcePage === scope || f.title === scope;
    return { ...result, findings: result.findings.filter(inScope), duplicates: result.duplicates.filter(g => [g.canonical, ...g.variants].some(p => p.title === scope)), mentions: result.mentions.filter(m => m.title === scope), oversized: result.oversized.filter(p => p.title === scope), emptyPages: [] };
  }, [result, scope]);
  const by = (k: HealthFinding['kind']) => scoped?.findings.filter(f => f.kind === k) ?? [];
  const broken = by('invalid-block-reference'), missing = by('missing-page-reference');
  const rescan = () => void scan();
  const hide: Hide = async (...keys) => {
    try {
      await ignore(ctx, ...keys);
      if (result) setResult(await publish(ctx, dropIgnored(lastResult ?? result, ignoredKeys(ctx)), () => ctx.signal.throwIfAborted()));
    } catch (e) { if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : String(e)); }
  };
  const removeBroken = async (list: HealthFinding[]) => {
    await reviewFix(ctx, t('移除失效块引用', 'Remove broken block references'), liveBrokenRefs(ctx.api, list.map(f => ({ uid: f.sourceUid ?? f.uid, target: f.target! }))), list.length, rescan);
  };
  const fixable = useMemo(() => (scoped ? queueItems(ctx, scoped).length : 0), [scoped]);

  const certainSections = scoped ? [
    { key: 'dup', n: scoped.duplicates.length, clean: t('没有重复写法', 'no duplicate spellings'), el: <Section key="dup" icon="git-merge" tone="warning" title={t('重复写法', 'Duplicate spellings')} count={scoped.duplicates.length} hint={t('只差大小写、空格或单复数的页面会把引用分散开。点选要保留的写法。', 'Pages that differ only by case, spacing or plural split your references. Pick the spelling to keep.')}><Duplicates ctx={ctx} result={scoped} rescan={rescan} hide={hide} /></Section> },
    { key: 'broken', n: broken.length, clean: t('没有失效块引用', 'no broken block references'), el: <Section key="broken" icon="disable" tone="danger" title={t('失效块引用', 'Broken block references')} count={broken.length} hint={t('被引用的块已删除，引用处显示为空。', 'The referenced block was deleted, so the reference shows nothing.')} actions={<Button small className="rgd-ghost" icon="eraser" onClick={() => void removeBroken(broken)}>{t('全部移除…', 'Remove all…')}</Button>}><Findings ctx={ctx} items={broken} kind="block" hide={hide} fix={f => removeBroken([f])} /></Section> },
    { key: 'missing', n: missing.length, clean: t('没有未找到的页面', 'no unresolved pages'), el: <Section key="missing" icon="search-template" tone="danger" title={t('未找到的页面', 'Unresolved pages')} count={missing.length} hint={t('引用的标题没有对应页面，常见于导入数据。', 'A referenced title has no page, common after imports.')}><Findings ctx={ctx} items={missing} kind="block" hide={hide} /></Section> },
  ] : [];
  const reviewSections = scoped ? [
    { key: 'mentions', n: new Set(scoped.mentions.map(m => m.title)).size, clean: t('没有未链接提及', 'no unlinked mentions'), el: <Section key="mentions" icon="link" tone="neutral" title={t('未链接提及', 'Unlinked mentions')} count={new Set(scoped.mentions.map(m => m.title)).size} hint={t('页面标题或你用过的别名以纯文本出现，可一键加链接。', 'A page title or an alias you already use appears as plain text. Link them in one step.')}><Mentions ctx={ctx} result={scoped} rescan={rescan} hide={hide} /></Section> },
    { key: 'empty', n: by('empty-referenced-page').length, clean: t('没有被链接的空页面', 'no linked empty pages'), el: <Section key="empty" icon="document" tone="neutral" title={t('被链接的空页面', 'Linked pages with no content')} count={by('empty-referenced-page').length} hint={t('可能是有意的索引页，不扣分。', 'May be an intentional index page. Not scored.')}><Findings ctx={ctx} items={by('empty-referenced-page')} kind="page" hide={hide} /></Section> },
    { key: 'orphan', n: by('orphan-candidate').length, clean: t('没有孤立页面', 'no isolated pages'), el: <Section key="orphan" icon="ungroup-objects" tone="neutral" title={t('孤立页面', 'Isolated pages')} count={by('orphan-candidate').length} hint={t('没有任何进出链接，不扣分。', 'No links in or out. Not scored.')}><Findings ctx={ctx} items={by('orphan-candidate')} kind="page" hide={hide} /></Section> },
    { key: 'big', n: scoped.oversized.length, clean: t('没有超大页面', 'no oversized pages'), el: <Section key="big" icon="maximize" tone="neutral" title={t('超大页面', 'Oversized pages')} count={scoped.oversized.length} hint={t('超过 400 个块或 4 万字的页面打开慢，可以拆分。', 'Pages over 400 blocks or 40k characters load slowly; consider splitting them.')}><Pages ctx={ctx} items={scoped.oversized} hide={hide} meta={(p: PageSize) => t(`${p.blocks} 个块 · ${Math.round(p.chars / 1000)}k 字`, `${p.blocks} blocks · ${Math.round(p.chars / 1000)}k characters`)} /></Section> },
    ...(readOptions(ctx).listEmptyPages ? [{ key: 'unref', n: scoped.emptyPages.length, clean: t('没有空且无引用的页面', 'no empty, unreferenced pages'), el: <Section key="unref" icon="trash" tone="neutral" title={t('空且无引用的页面', 'Empty, unreferenced pages')} count={scoped.emptyPages.length} hint={t('没有内容也没有人引用，多为改名或打错留下的。', 'No content and no references, usually left behind by renames or typos.')}><Pages ctx={ctx} items={scoped.emptyPages} hide={hide} meta={() => ''} remove={p => reviewFix(ctx, t('删除空页面', 'Delete empty page'), [{ kind: 'delete-page', uid: p.uid, title: p.title }], 1, rescan)} /></Section> }] : []),
  ] : [];
  const group = (title: string, caption: string, list: typeof certainSections) => {
    const active = list.filter(s => s.n > 0), clean = list.filter(s => s.n === 0);
    return (
      <div className="rgd-group">
        <div className="rgd-group-head"><span>{title}</span><span className="rgd-group-caption">{caption}</span></div>
        {active.map(s => s.el)}
        {clean.length > 0 && <div className="rgd-clean"><Icon icon="tick-circle" iconSize={13} />{clean.map(s => s.clean).join(' · ')}</div>}
      </div>
    );
  };
  const report = () => {
    if (!scoped) return '';
    const lines = [`# Graph Doctor report — ${new Date().toISOString().slice(0, 10)}`, '', `Health score: **${scoped.score}** · ${scoped.certain} certain problems · ${scoped.review} to review · ${scoped.scannedPages} pages / ${scoped.scannedBlocks} blocks`, ''];
    lines.push('## Duplicate spellings', ...scoped.duplicates.map(g => `- ${[g.canonical, ...g.variants].map(p => `[[${p.title}]] (${g.references[p.title] ?? 0})`).join(' · ')}`), '');
    lines.push('## Broken block references', ...broken.map(f => `- ${f.sourcePage}: ((${f.target}))`), '');
    lines.push('## Unresolved pages', ...missing.map(f => `- ${f.sourcePage}: [[${f.target}]]`), '');
    lines.push('## Unlinked mentions', ...[...new Set(scoped.mentions.map(m => m.title))].map(title => `- [[${title}]]: ${scoped.mentions.filter(m => m.title === title).length}`), '');
    lines.push('## Oversized pages', ...scoped.oversized.map(p => `- [[${p.title}]]: ${p.blocks} blocks`));
    return lines.join('\n') + '\n';
  };
  const moreMenu = (
    <BPMenu>
      <BPMenuItem icon="clipboard" text={t('复制 Markdown 报告', 'Copy Markdown report')} onClick={() => { void navigator.clipboard.writeText(report()); ctx.toast(t('报告已复制。', 'Report copied.'), 'success'); }} />
      <BPMenuItem icon="download" text={t('下载 JSON 报告', 'Download JSON report')} onClick={() => {
        if (!scoped) return;
        const json = JSON.stringify({ generatedAt: new Date().toISOString(), score: scoped.score, certain: scoped.certain, review: scoped.review, duplicates: scoped.duplicates.map(g => ({ keep: g.canonical.title, variants: g.variants.map(v => v.title), references: g.references })), findings: scoped.findings.map(f => ({ kind: f.kind, page: f.sourcePage ?? f.title, target: f.target })), mentions: scoped.mentions.map(m => ({ page: m.title, block: m.blockUid, text: m.text })), oversized: scoped.oversized }, null, 2);
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = `graph-doctor-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }} />
      <BPMenuItem icon="lab-test" text={t('用示例页试试', 'Try with a sample page')} onClick={() => void trySample(ctx)} />
    </BPMenu>
  );

  return (
    <div className="rgd-view">
      <header className="rgd-head">
        <ScoreRing score={scoped ? scoped.score : null} t={t} />
        <div className="rgd-title">
          <h1>{t('图谱医生', 'Graph Doctor')}{scope && <Tag minimal round className="rgd-scope" onRemove={() => ctx.api.ui.mainWindow.openComponent?.('rgd-doctor', { args: [] })}>{scope}</Tag>}</h1>
          <p className="rgd-sub">{scoped
            ? t(`${scoped.certain} 个确定问题 · ${scoped.review} 项建议复查`, `${plural(scoped.certain, 'certain problem', 'certain problems')} · ${scoped.review} to review`)
            : t('只读扫描。修复需要你预览并确认，都可撤销。', 'Read-only scan. Fixes are previewed and can be undone.')}</p>
          {scoped && <p className="rgd-stats">{t(`扫描 ${scoped.scannedPages} 页 · ${scoped.scannedBlocks} 块 · ${scoped.ms} ms`, `${scoped.scannedPages} pages · ${scoped.scannedBlocks} blocks · ${scoped.ms} ms`)}</p>}
        </div>
        <Trend ctx={ctx} />
        <div className="rgd-head-actions">
          {fixable > 0 && !queue && <Button intent="primary" icon="layers" onClick={() => setQueue(true)}>{t(`逐条处理 ${fixable}`, `Review ${fixable} one by one`)}</Button>}
          <Button minimal icon="refresh" loading={progress !== null} onClick={rescan} title={t('重新扫描', 'Rescan')} aria-label={t('重新扫描', 'Rescan')} />
          <BPPopover content={moreMenu} position={Position.BOTTOM_RIGHT}><Button minimal icon="more" aria-label={t('更多', 'More')} /></BPPopover>
        </div>
      </header>
      {progress !== null && <ProgressBar value={progress / 100} intent="primary" className="rgd-progress" stripes={false} />}
      {error && <div className="rgd-error"><Icon icon="error" />{error}</div>}
      {scoped && queue && <Queue ctx={ctx} result={scoped} onExit={() => { setQueue(false); rescan(); }} />}
      {scoped && !queue && (
        <Tabs id="rgd-tabs" renderActiveTabPanelOnly large>
          <Tab id="issues" title={t('问题', 'Problems')} panel={scoped.certain + scoped.review === 0
            ? <Empty icon="heart" title={t('图谱很健康', 'Your graph looks healthy')}><p>{t('没有发现确定问题，也没有需要复查的项目。想看看它能做什么？', 'Nothing to fix and nothing to review. Curious what it can do?')}</p><Button icon="lab-test" onClick={() => void trySample(ctx)}>{t('用示例页试试', 'Try with a sample page')}</Button></Empty>
            : <div className="rgd-sections">
              {group(t('需要修复', 'Needs fixing'), t('计入健康分', 'counts toward the score'), certainSections)}
              {group(t('建议复查', 'Worth a look'), t('不计分', 'not scored'), reviewSections)}
            </div>} />
          <Tab id="tags" title={t(`标签 ${scoped.tags.length}`, `Tags ${scoped.tags.length}`)} panel={<Tags ctx={ctx} result={scoped} rescan={rescan} />} />
          <Tab id="log" title={t('修改记录', 'Change log')} panel={<ChangeLog ctx={ctx} rescan={rescan} />} />
        </Tabs>
      )}
    </div>
  );
}

/** Page chips: problems on this page, fixable without opening Graph Doctor. */
export function PageChips({ ctx, pageUid, title }: { ctx: Ctx; pageUid: string; title: string }) {
  const [r, setR] = useState(lastResult);
  useEffect(() => { const on = () => setR(lastResult); document.addEventListener('rgd:result', on); return () => document.removeEventListener('rgd:result', on); }, []);
  if (!r) return null;
  const t = ctx.t;
  const here = r.data.blocks.filter(b => b.pageUid === pageUid);
  const own = r.duplicates.find(g => [g.canonical, ...g.variants].some(p => p.uid === pageUid));
  // Variant spellings referenced from this page (seen in Roam: the sample showed no chip for them).
  const used = r.duplicates.filter(g => g !== own && g.variants.some(v => here.some(b => b.text.includes(v.title) && referencingBlocks([b], v.title).length)));
  const broken = r.findings.filter(f => f.kind === 'invalid-block-reference' && f.sourcePage === title);
  const mentionsOf = r.mentions.filter(m => m.pageUid === pageUid);
  const hereIds = new Set(here.map(b => b.uid));
  const mentionsIn = r.mentions.filter(m => hereIds.has(m.blockUid));
  if (!own && !used.length && !broken.length && !mentionsOf.length && !mentionsIn.length) return null;
  const refresh = () => void diagnose(ctx, ctx.signal, () => {}).catch(() => { /* cancelled */ });
  const merge = (g: DuplicateGroup) => reviewFix(ctx, t(`统一为“${g.canonical.title}”`, `Use “${g.canonical.title}” everywhere`), liveMerge(ctx.api, g, ignoredTitles(ctx)), g.variants.length, refresh, contentWarning(ctx, g));
  const link = (list: Mention[], label: string) => reviewFix(ctx, label, liveMentions(ctx.api, list, r.terms), list.length, refresh);
  return <>
    {own && <Chip intent="warning" icon="git-merge" title={t('点击预览合并', 'Click to preview the merge')} onClick={() => void merge(own)}>{t(`另有写法 ${[own.canonical, ...own.variants].filter(p => p.uid !== pageUid).map(p => p.title).join('、')} · 统一为“${own.canonical.title}”`, `Also spelled ${[own.canonical, ...own.variants].filter(p => p.uid !== pageUid).map(p => p.title).join(', ')} · use “${own.canonical.title}”`)}</Chip>}
    {used.map(g => <Chip key={g.key} intent="warning" icon="git-merge" title={t('点击预览合并', 'Click to preview the merge')} onClick={() => void merge(g)}>{t(`本页用了 ${g.variants.map(v => v.title).join('、')} · 统一为“${g.canonical.title}”`, `Uses ${g.variants.map(v => v.title).join(', ')} · use “${g.canonical.title}”`)}</Chip>)}
    {broken.length > 0 && <Chip intent="danger" icon="disable" onClick={() => void reviewFix(ctx, t('移除失效块引用', 'Remove broken block references'), liveBrokenRefs(ctx.api, broken.map(f => ({ uid: f.sourceUid ?? f.uid, target: f.target! }))), broken.length, refresh)}>{t(`${broken.length} 个失效块引用 · 移除`, `${plural(broken.length, 'broken block reference', 'broken block references')} · remove`)}</Chip>}
    {mentionsIn.length > 0 && <Chip icon="link" onClick={() => void link(mentionsIn, t('给本页的提及加链接', 'Link mentions on this page'))}>{t(`本页 ${mentionsIn.length} 处提及未加链接 · 加链接`, `${plural(mentionsIn.length, 'unlinked mention', 'unlinked mentions')} on this page · link`)}</Chip>}
    {mentionsOf.length > 0 && <Chip icon="link" onClick={() => void link(mentionsOf, t(`把提及链接到 [[${title}]]`, `Link mentions to [[${title}]]`))}>{t(`别处 ${mentionsOf.length} 处提到本页但没链接 · 加链接`, `${plural(mentionsOf.length, 'unlinked mention', 'unlinked mentions')} of this page elsewhere · link`)}</Chip>}
  </>;
}

export function SettingsPanel({ ctx }: { ctx: Ctx }) {
  const t = ctx.t;
  const [opts, setOpts] = useState(readOptions(ctx));
  const large = useMemo(() => pageCount(ctx) > LARGE_GRAPH_PAGES, []);
  const [draft, setDraft] = useState(opts.exclusions.filter(r => !PROTECTED_RULES.includes(r)).join('\n'));
  const [ignoredN, setIgnoredN] = useState(ctx.settings.get<string[]>('ignored', []).length);
  const save = (next: DoctorOptions) => { setOpts(next); void ctx.settings.set('options', { ...next, exclusions: next.exclusions.filter(r => !PROTECTED_RULES.includes(r)) }); };
  const BPSwitch = Switch as unknown as React.ComponentType<any>;
  return (
    <div className="rgd-settings rs2-ui">
      <BPSwitch checked={opts.spellingGuard} label={t('新建页面时提醒拼写变体', 'Warn about spelling variants when a page is created')} onChange={(e: any) => save({ ...opts, spellingGuard: e.target.checked })} />
      <BPSwitch checked={opts.dailyCheck ?? !large} label={large && opts.dailyCheck === undefined ? t(`打开图谱后空闲时检查一次（只读）。这个图谱超过 ${LARGE_GRAPH_PAGES} 页，默认关闭`, `Check once after the graph opens, when idle (read-only). Off by default here: over ${LARGE_GRAPH_PAGES.toLocaleString('en')} pages`) : t('打开图谱后空闲时检查一次（只读）', 'Check once after the graph opens, when idle (read-only)')} onChange={(e: any) => save({ ...opts, dailyCheck: e.target.checked })} />
      <BPSwitch checked={opts.ignoreJournals} label={t('忽略日记页', 'Ignore daily notes')} onChange={(e: any) => save({ ...opts, ignoreJournals: e.target.checked })} />
      <BPSwitch checked={opts.includeOrphans} label={t('列出孤立页面', 'List isolated pages')} onChange={(e: any) => save({ ...opts, includeOrphans: e.target.checked })} />
      <BPSwitch checked={opts.listEmptyPages} label={t('列出空且无引用的页面（可删除）', 'List empty, unreferenced pages (deletable)')} onChange={(e: any) => save({ ...opts, listEmptyPages: e.target.checked })} />
      <p className="rgd-settings-label">{t('始终忽略（内置）', 'Always ignored (built in)')}</p>
      <p>{PROTECTED_RULES.map(r => <Tag key={r} minimal round className="rgd-rule">{r}</Tag>)}</p>
      <label className={Classes.LABEL}>{t('另外忽略的页面（每行一个；以 * 结尾表示前缀）', 'Also ignore (one per line; end with * for a prefix)')}
        <textarea className={`${Classes.INPUT} ${Classes.FILL}`} rows={4} value={draft} onChange={e => setDraft(e.target.value)} onBlur={() => save({ ...opts, exclusions: [...PROTECTED_RULES, ...draft.split('\n').map(s => s.trim()).filter(Boolean)] })} />
      </label>
      <div className="rgd-settings-row">
        <Button small icon="eye-open" disabled={!ignoredN} onClick={async () => { await ctx.settings.set('ignored', []); setIgnoredN(0); ctx.toast(t('已恢复所有忽略项。', 'Ignored items restored.'), 'success'); }}>{t(`恢复已忽略的 ${ignoredN} 项`, `Restore ${ignoredN} ignored items`)}</Button>
        <Button small icon="lab-test" onClick={() => void trySample(ctx)}>{t('用示例页试试', 'Try with a sample page')}</Button>
        <Button small icon="trash" onClick={async () => { const n = await ctx.removeSamples([SAMPLE_TITLE]); if (n) ctx.toast(t(`已移除 ${n} 个示例页。`, `Removed ${plural(n, 'sample page', 'sample pages')}.`), 'success'); }}>{t('移除示例页', 'Remove sample pages')}</Button>
      </div>
    </div>
  );
}
