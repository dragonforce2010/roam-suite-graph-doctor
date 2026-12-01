import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Classes, HTMLSelect, Icon, InputGroup, ProgressBar, Tab, Tag } from '@blueprintjs/core';
import type { Ctx } from '../../core/src/v2/runtime.tsx';
import { Callout, Card, Empty, Tabs } from '../../core/src/v2/ui.tsx';
import { defaultOptions, excluded, scanGraph } from '../../graph-health/src/analyze.ts';
import type { HealthFinding, HealthOptions } from '../../graph-health/src/analyze.ts';
import { duplicateGroups, healthScore, mergeChanges, removeBrokenRefChanges, tagInventory } from './model.ts';
import type { DuplicateGroup, TagUse } from './model.ts';
import { loadGraph } from './data.ts';
import type { GraphData } from './data.ts';

export const PROTECTED_RULES = defaultOptions.exclusions;
export interface Summary { score: number; certain: number; review: number; at: number }
export const readOptions = (ctx: Ctx): HealthOptions => {
  const o = ctx.settings.get<Partial<HealthOptions>>('options', {});
  const extra = (o.exclusions ?? []).filter(r => !PROTECTED_RULES.includes(r));
  return { exclusions: [...PROTECTED_RULES, ...extra], ignoreJournals: o.ignoreJournals ?? true, includeOrphans: o.includeOrphans ?? true };
};

interface Result { data: GraphData; findings: HealthFinding[]; duplicates: DuplicateGroup[]; tags: TagUse[]; score: number; certain: number; review: number; scannedPages: number; scannedBlocks: number; ms: number }

export async function diagnose(ctx: Ctx, signal: AbortSignal, progress: (p: number) => void): Promise<Result> {
  const started = performance.now();
  const data = await loadGraph(ctx.api);
  const options = readOptions(ctx);
  const report = await scanGraph(data.pages, data.blocks, options, signal, p => progress(10 + p * 0.85));
  const duplicates = duplicateGroups(data.pages, data.refCount, title => excluded(title, options.exclusions));
  const { score, certain, review } = healthScore(report, duplicates);
  const summary: Summary = { score, certain, review, at: Date.now() };
  await ctx.settings.set('summary', summary);
  document.dispatchEvent(new CustomEvent('rgd:summary', { detail: summary }));
  return { data, findings: report.findings, duplicates, tags: tagInventory(data.blocks, data.pages, duplicates), score, certain, review, scannedPages: report.scannedPages, scannedBlocks: report.scannedBlocks, ms: Math.round(performance.now() - started) };
}

const open = (ctx: Ctx, uid: string, sidebar = false) => ctx.navigate(uid, sidebar);

function Link({ ctx, uid, children }: { ctx: Ctx; uid: string; children: React.ReactNode }) {
  return <a className="rgd-link" href="#" onClick={e => { e.preventDefault(); void open(ctx, uid, e.shiftKey); }} title={ctx.t('点击打开，Shift+点击在侧栏打开', 'Click to open, Shift+click for the sidebar')}>{children}</a>;
}

function Section({ icon, title, count, intent, hint, empty, children, actions }: { icon: string; title: string; count: number; intent?: 'danger' | 'warning' | 'none'; hint: string; empty: string; children: React.ReactNode; actions?: React.ReactNode }) {
  const [openState, setOpen] = useState(count > 0 && count <= 30);
  return (
    <Card className="rgd-section" elevation={0}>
      <div className="rgd-section-head" onClick={() => setOpen(!openState)} role="button" aria-expanded={openState}>
        <Icon icon={icon as any} /> <strong>{title}</strong> <Tag minimal round intent={count ? (intent ?? 'none') : 'success'}>{count}</Tag>
        <span className={`${Classes.TEXT_MUTED} rgd-hint`}>{hint}</span>
        <span className="rgd-actions" onClick={e => e.stopPropagation()}>{actions}</span>
        <Icon icon={openState ? 'chevron-up' : 'chevron-down'} />
      </div>
      {openState && <div className="rgd-section-body">{count ? children : <p className={Classes.TEXT_MUTED}>{empty}</p>}</div>}
    </Card>
  );
}

function Duplicates({ ctx, result, rescan }: { ctx: Ctx; result: Result; rescan(): void }) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  return <>{result.duplicates.map(group => {
    const all = [group.canonical, ...group.variants];
    const target = all.find(p => p.title === (choice[group.key] ?? group.canonical.title))!;
    const merged = { ...group, canonical: target, variants: all.filter(p => p !== target) };
    return (
      <div className="rgd-row" key={group.key}>
        <div className="rgd-row-main">
          {all.map(p => <Tag key={p.uid} minimal interactive intent={p === target ? 'primary' : 'none'} onClick={() => open(ctx, p.uid)}>{p.title} · {group.references[p.title] ?? 0}</Tag>)}
        </div>
        <HTMLSelect minimal value={target.title} onChange={e => setChoice({ ...choice, [group.key]: e.currentTarget.value })} aria-label={ctx.t('保留的写法', 'Spelling to keep')}>
          {all.map(p => <option key={p.uid} value={p.title}>{ctx.t('保留', 'Keep')} “{p.title}”</option>)}
        </HTMLSelect>
        <Button small intent="primary" icon="git-merge" onClick={async () => {
          const rec = await ctx.writes.review(ctx.t(`统一为“${target.title}”`, `Use “${target.title}” everywhere`), mergeChanges(merged, result.data.blocks));
          if (rec) rescan();
        }}>{ctx.t('统一写法', 'Merge')}</Button>
      </div>
    );
  })}</>;
}

function Findings({ ctx, items, kind }: { ctx: Ctx; items: HealthFinding[]; kind: 'block' | 'page' }) {
  const [filter, setFilter] = useState('');
  const shown = items.filter(f => !filter || `${f.title} ${f.sourcePage ?? ''} ${f.target ?? ''}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 300);
  return <>
    {items.length > 8 && <InputGroup leftIcon="search" small placeholder={ctx.t('筛选', 'Filter')} value={filter} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)} className="rgd-filter" />}
    {shown.map((f, i) => (
      <div className="rgd-row" key={`${f.uid}-${f.target ?? ''}-${i}`}>
        <div className="rgd-row-main">
          {kind === 'block'
            ? <><Link ctx={ctx} uid={f.sourceUid ?? f.uid}>{f.sourcePage ?? ctx.t('块', 'Block')}</Link> <span className="rgd-snippet">{f.title.slice(0, 160)}</span>{f.target && <Tag minimal intent="danger">{f.kind === 'invalid-block-reference' ? `((${f.target}))` : `[[${f.target}]]`}</Tag>}</>
            : <><Link ctx={ctx} uid={f.uid}>{f.title}</Link> <span className={Classes.TEXT_MUTED}>{ctx.t(`引用 ${f.references}`, `${f.references} references`)}</span></>}
        </div>
      </div>
    ))}
  </>;
}

function Tags({ ctx, result, rescan }: { ctx: Ctx; result: Result; rescan(): void }) {
  const [filter, setFilter] = useState('');
  const rows = result.tags.filter(t => !filter || t.title.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  return <>
    <InputGroup leftIcon="search" placeholder={ctx.t('搜索标签', 'Search tags')} value={filter} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFilter(e.target.value)} className="rgd-filter" />
    <table className={`${Classes.HTML_TABLE} ${Classes.HTML_TABLE_CONDENSED} rgd-table`}><thead><tr><th>{ctx.t('标签', 'Tag')}</th><th>{ctx.t('使用块数', 'Blocks')}</th><th /></tr></thead><tbody>
      {rows.map(t => <tr key={t.uid}><td><Link ctx={ctx} uid={t.uid}>#{t.title}</Link></td><td>{t.uses}</td><td>{t.variantOf && <Button small minimal intent="warning" icon="git-merge" onClick={async () => {
        const group = result.duplicates.find(g => g.canonical.title === t.variantOf);
        if (!group) return;
        const one = { ...group, variants: group.variants.filter(v => v.title === t.title) };
        if (await ctx.writes.review(ctx.t(`把 #${t.title} 改为 #${t.variantOf}`, `Replace #${t.title} with #${t.variantOf}`), mergeChanges(one, result.data.blocks))) rescan();
      }}>{ctx.t(`改为 #${t.variantOf}`, `Use #${t.variantOf}`)}</Button>}</td></tr>)}
    </tbody></table>
  </>;
}

function ChangeLog({ ctx, rescan }: { ctx: Ctx; rescan(): void }) {
  const [, force] = useState(0);
  const log = ctx.writes.log();
  if (!log.length) return <Empty icon="history" title={ctx.t('还没有修改记录', 'No changes yet')}><p>{ctx.t('通过图谱医生应用的每次修复都会记录在这里，可随时撤销。', 'Every fix applied by Graph Doctor is listed here and can be undone.')}</p></Empty>;
  return <>{log.map(r => (
    <div className="rgd-row" key={r.id}>
      <div className="rgd-row-main"><strong>{r.label}</strong> <span className={Classes.TEXT_MUTED}>{new Date(r.at).toLocaleString()} · {ctx.t(`${r.changes.length} 项`, `${r.changes.length} changes`)}</span></div>
      <Button small icon="undo" onClick={async () => {
        const { undone, conflicts } = await ctx.writes.undo(r.id);
        ctx.toast(conflicts ? ctx.t(`已撤销 ${undone} 项；${conflicts} 个块之后又被编辑过，未改动。`, `Undid ${undone}; ${conflicts} blocks were edited since and were left as they are.`) : ctx.t(`已撤销 ${undone} 项。`, `Undid ${undone} changes.`), conflicts ? 'warning' : 'success');
        force(x => x + 1); rescan();
      }}>{ctx.t('撤销', 'Undo')}</Button>
    </div>
  ))}</>;
}

export function DoctorView({ ctx, args }: { ctx: Ctx; args: unknown[] }) {
  const empty = ctx.t('没有发现问题。', 'Nothing found.');
  const scope = typeof args[0] === 'string' ? args[0] as string : '';
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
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
    return { ...result, findings: result.findings.filter(inScope), duplicates: result.duplicates.filter(g => [g.canonical, ...g.variants].some(p => p.title === scope)) };
  }, [result, scope]);
  const by = (k: HealthFinding['kind']) => scoped?.findings.filter(f => f.kind === k) ?? [];
  const broken = by('invalid-block-reference');
  const rescan = () => void scan();
  return (
    <div className="rgd-view">
      <header className="rgd-head">
        <div className={`rgd-score ${scoped ? (scoped.score >= 90 ? 'good' : scoped.score >= 70 ? 'fair' : 'poor') : ''}`} aria-label={ctx.t('健康分', 'Health score')}>{scoped ? scoped.score : '—'}</div>
        <div className="rgd-title">
          <h1 className={Classes.HEADING}>{ctx.t('图谱医生', 'Graph Doctor')}{scope && <Tag minimal className="rgd-scope">{scope}</Tag>}</h1>
          <p className={Classes.TEXT_MUTED}>{scoped
            ? ctx.t(`${scoped.certain} 个确定问题 · ${scoped.review} 项建议复查 · 扫描 ${scoped.scannedPages} 页 / ${scoped.scannedBlocks} 块，用时 ${scoped.ms} ms`, `${scoped.certain} certain problems · ${scoped.review} to review · ${scoped.scannedPages} pages / ${scoped.scannedBlocks} blocks in ${scoped.ms} ms`)
            : ctx.t('只读扫描。修复需要你预览并确认，可撤销。', 'Read-only scan. Fixes need your review and can be undone.')}</p>
        </div>
        <Button icon="refresh" onClick={rescan} loading={progress !== null}>{ctx.t('重新扫描', 'Rescan')}</Button>
      </header>
      {progress !== null && <ProgressBar value={progress / 100} intent="primary" className="rgd-progress" />}
      {error && <Callout intent="danger" icon="error">{error}</Callout>}
      {scoped && (
        <Tabs id="rgd-tabs" renderActiveTabPanelOnly large>
          <Tab id="issues" title={ctx.t('问题', 'Problems')} panel={<div className="rgd-sections">
            <Section empty={empty} icon="git-merge" title={ctx.t('重复写法', 'Duplicate spellings')} count={scoped.duplicates.length} intent="warning" hint={ctx.t('只差大小写、空格或单复数的页面，会把引用分散到多个页面。', 'Pages that differ only by case, spacing or plural split your references.')}>
              <Duplicates ctx={ctx} result={scoped} rescan={rescan} />
            </Section>
            <Section empty={empty} icon="disable" title={ctx.t('失效块引用', 'Broken block references')} count={broken.length} intent="danger" hint={ctx.t('被引用的块已删除，引用处显示为空。', 'The referenced block was deleted; the reference renders empty.')}
              actions={broken.length ? <Button small intent="danger" icon="eraser" onClick={async () => {
                const changes = removeBrokenRefChanges(broken.map(f => ({ uid: f.sourceUid ?? f.uid, text: scoped.data.blocks.find(b => b.uid === (f.sourceUid ?? f.uid))?.text ?? f.title, target: f.target! })));
                if (await ctx.writes.review(ctx.t('移除失效块引用', 'Remove broken block references'), changes)) rescan();
              }}>{ctx.t('全部移除…', 'Remove all…')}</Button> : null}>
              <Findings ctx={ctx} items={broken} kind="block" />
            </Section>
            <Section empty={empty} icon="search-template" title={ctx.t('未找到的页面', 'Unresolved pages')} count={by('missing-page-reference').length} intent="danger" hint={ctx.t('引用的标题没有对应页面（常见于导入数据）。', 'A referenced title has no page (common after imports).')}>
              <Findings ctx={ctx} items={by('missing-page-reference')} kind="block" />
            </Section>
            <Section empty={empty} icon="document" title={ctx.t('被链接的空页面', 'Linked pages with no content')} count={by('empty-referenced-page').length} hint={ctx.t('建议复查，不扣分：可能是有意的索引页。', 'For review, not scored: may be an intentional index page.')}>
              <Findings ctx={ctx} items={by('empty-referenced-page')} kind="page" />
            </Section>
            <Section empty={empty} icon="ungroup-objects" title={ctx.t('孤立页面', 'Isolated pages')} count={by('orphan-candidate').length} hint={ctx.t('建议复查，不扣分：没有任何进出链接。', 'For review, not scored: no links in or out.')}>
              <Findings ctx={ctx} items={by('orphan-candidate')} kind="page" />
            </Section>
          </div>} />
          <Tab id="tags" title={ctx.t(`标签 ${scoped.tags.length}`, `Tags ${scoped.tags.length}`)} panel={<Tags ctx={ctx} result={scoped} rescan={rescan} />} />
          <Tab id="log" title={ctx.t('修改记录', 'Change log')} panel={<ChangeLog ctx={ctx} rescan={rescan} />} />
        </Tabs>
      )}
    </div>
  );
}

export function SettingsPanel({ ctx }: { ctx: Ctx }) {
  const [opts, setOpts] = useState(readOptions(ctx));
  const [draft, setDraft] = useState(opts.exclusions.filter(r => !PROTECTED_RULES.includes(r)).join('\n'));
  const save = (next: HealthOptions) => { setOpts(next); void ctx.settings.set('options', { ...next, exclusions: next.exclusions.filter(r => !PROTECTED_RULES.includes(r)) }); };
  return (
    <div className="rgd-settings">
      <p>{ctx.t('始终忽略（内置）：', 'Always ignored (built in):')} {PROTECTED_RULES.map(r => <Tag key={r} minimal>{r}</Tag>)}</p>
      <label className={Classes.LABEL}>{ctx.t('另外忽略的页面（每行一个；以 * 结尾表示前缀）', 'Also ignore (one per line; end with * for a prefix)')}
        <textarea className={`${Classes.INPUT} ${Classes.FILL}`} rows={5} value={draft} onChange={e => setDraft(e.target.value)} onBlur={() => save({ ...opts, exclusions: [...PROTECTED_RULES, ...draft.split('\n').map(s => s.trim()).filter(Boolean)] })} />
      </label>
      <label className={Classes.CHECKBOX}><input type="checkbox" checked={opts.ignoreJournals} onChange={e => save({ ...opts, ignoreJournals: e.target.checked })} /><span className={Classes.CONTROL_INDICATOR} />{ctx.t('忽略日记页', 'Ignore daily notes')}</label>
      <label className={Classes.CHECKBOX}><input type="checkbox" checked={opts.includeOrphans} onChange={e => save({ ...opts, includeOrphans: e.target.checked })} /><span className={Classes.CONTROL_INDICATOR} />{ctx.t('列出孤立页面', 'List isolated pages')}</label>
    </div>
  );
}
