import { defineExtension } from '../../core/src/v2/runtime.tsx';
import type { Ctx } from '../../core/src/v2/runtime.tsx';
import { clearResult, contentWarning, diagnose, DoctorView, ignoredTitles, LARGE_GRAPH_PAGES, lastResult, PageChips, pageCount, readOptions, SettingsPanel, trySample } from './doctor.tsx';
import { createdPages, liveMerge } from './live.ts';
import { uidFromBlockId } from '../../core/src/v2/model.ts';
import type { Summary } from './doctor.tsx';
import { guardMatch } from './model.ts';

const css = `
.rgd-main{height:100%;overflow:auto}
.rgd-view{max-width:960px;margin:0 auto;padding:32px 28px 96px;color:var(--rs-fg)}
.rgd-head{display:flex;align-items:center;gap:20px;margin-bottom:18px;flex-wrap:wrap}
.rgd-ring{position:relative;width:84px;height:84px;flex:0 0 84px}
.rgd-ring circle{fill:none;stroke-width:7}
.rgd-ring-track{stroke:var(--rs-border)}
.rgd-ring-value{stroke:var(--rs-subtle);stroke-linecap:round;transition:stroke-dasharray .6s var(--rs-ease)}
.rgd-ring.good .rgd-ring-value{stroke:var(--rs-success)}.rgd-ring.fair .rgd-ring-value{stroke:var(--rs-warning)}.rgd-ring.poor .rgd-ring-value{stroke:var(--rs-danger)}
.rgd-ring-score{position:absolute;inset:0;display:grid;place-items:center;font-size:26px;font-weight:700;letter-spacing:-.02em}
.rgd-title{flex:1;min-width:220px}
.rgd-title h1{margin:0;font-size:26px;font-weight:700;letter-spacing:-.01em;color:var(--rs-fg);display:flex;align-items:center;gap:10px}
.rgd-sub{margin:6px 0 0;color:var(--rs-fg);font-size:14px;font-weight:500}
.rgd-stats{margin:2px 0 0;color:var(--rs-subtle);font-size:12px}
.rgd-trend{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
.rgd-spark polyline{fill:none;stroke:var(--rs-accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.rgd-spark-area{fill:var(--rs-accent-soft)}
.rgd-trend-meta{display:flex;gap:10px;font-size:12px;color:var(--rs-muted)}
.rgd-trend-meta .is-up{color:var(--rs-success);font-weight:600}.rgd-trend-meta .is-down{color:var(--rs-danger);font-weight:600}
.rgd-head-actions{display:flex;align-items:center;gap:4px}
.rgd-progress{margin:0 0 14px;height:3px!important;border-radius:2px}
.rgd-error{display:flex;gap:8px;align-items:center;color:var(--rs-danger);background:var(--rs-danger-soft);border-radius:var(--rs-radius-sm);padding:10px 12px;margin-bottom:12px}
.rgd-sections{display:flex;flex-direction:column;gap:22px;margin-top:10px}
.rgd-group{display:flex;flex-direction:column;gap:10px}
.rgd-group-head{display:flex;align-items:baseline;gap:8px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--rs-muted)}
.rgd-group-caption{font-weight:500;text-transform:none;letter-spacing:0;color:var(--rs-subtle)}
.rgd-clean{display:flex;align-items:center;gap:8px;color:var(--rs-success);font-size:13px;padding:2px 4px}
.rgd-section{border:1px solid var(--rs-border);border-radius:var(--rs-radius);background:var(--rs-surface);box-shadow:var(--rs-shadow);overflow:hidden}
.rgd-section-head{display:flex;align-items:center;gap:12px;padding:12px 14px;cursor:pointer;transition:background var(--rs-fast)}
.rgd-section-head:hover{background:var(--rs-hover)}
.rgd-section-icon{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;flex:0 0 28px;background:var(--rs-hover);color:var(--rs-muted)}
.rgd-section.is-danger .rgd-section-icon{background:var(--rs-danger-soft);color:var(--rs-danger)}
.rgd-section.is-warning .rgd-section-icon{background:var(--rs-warning-soft);color:var(--rs-warning)}
.rgd-section-title{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;column-gap:8px;row-gap:2px}
.rgd-section-title strong{font-size:14px;font-weight:600;color:var(--rs-fg)}
.rgd-count{font-size:12px;font-weight:600;color:var(--rs-muted);background:var(--rs-hover);border-radius:9px;padding:0 7px;line-height:18px}
.rgd-section.is-danger .rgd-count{color:var(--rs-danger);background:var(--rs-danger-soft)}.rgd-section.is-warning .rgd-count{color:var(--rs-warning);background:var(--rs-warning-soft)}
.rgd-hint{flex-basis:100%;font-size:12px;color:var(--rs-muted)}
.rgd-actions{display:flex;gap:6px}
.rgd-ghost.bp3-button{background:transparent!important;box-shadow:inset 0 0 0 1px var(--rs-border-strong)!important;color:var(--rs-fg)!important}.rgd-ghost.bp3-button:hover{background:var(--rs-hover)!important}.rgd-ghost .bp3-icon{color:var(--rs-muted)!important}
.rgd-chevron{color:var(--rs-subtle)}
.rgd-section-body{padding:2px 14px 8px;border-top:1px solid var(--rs-border)}
.rgd-row{display:flex;align-items:center;gap:10px;min-height:40px;padding:6px 0;border-bottom:1px solid var(--rs-border)}
.rgd-row:last-child{border-bottom:0}
.rgd-row-main{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:13px;line-height:1.5}
.rgd-row-actions{display:flex;gap:4px;opacity:0;transition:opacity var(--rs-fast)}
.rgd-row:hover .rgd-row-actions,.rgd-row:focus-within .rgd-row-actions{opacity:1}
@media (hover:none){.rgd-row-actions{opacity:1}}
.rgd-link{color:var(--rs-accent);font-weight:500}.rgd-link.is-muted{color:var(--rs-muted);font-weight:500;font-size:12px}
.rgd-meta{color:var(--rs-muted);font-size:12px}
.rgd-snippet{color:var(--rs-fg);overflow-wrap:anywhere}
.rgd-ref{color:var(--rs-accent)}.rgd-tag{color:var(--rs-muted)}.rgd-task{color:var(--rs-muted);margin-right:2px}
.rgd-bref,.rgd-broken{display:inline-flex;align-items:center;gap:4px;padding:0 6px;border-radius:4px;font-size:11px;line-height:18px;vertical-align:1px}
.rgd-bref{background:var(--rs-hover);color:var(--rs-muted)}
.rgd-broken{background:var(--rs-danger-soft);color:var(--rs-danger);font-weight:600}
.rgd-missing{font-size:11px}
.rgd-quote{flex-basis:100%;color:var(--rs-muted);font-size:12px}.rgd-quote mark{background:var(--rs-accent-soft);color:var(--rs-fg);border-radius:3px;padding:0 2px}
.rgd-pick-label{font-size:12px;color:var(--rs-muted)}
.rgd-variant{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;border:1px solid var(--rs-border-strong);background:var(--rs-surface);color:var(--rs-fg)!important;font-size:13px;cursor:pointer;transition:all var(--rs-fast)}
.rgd-variant:hover{border-color:var(--rs-accent)}
.rgd-variant.is-target{background:var(--rs-accent);border-color:var(--rs-accent);color:#fff!important;font-weight:600}
.rgd-variant-n{font-size:11px;opacity:.7}
.rgd-filter{margin:10px 0;max-width:320px}
.rgd-tags{display:flex;flex-direction:column;margin-top:6px}
.rgd-tag-row{display:grid;grid-template-columns:minmax(140px,1.2fr) 2fr 90px 160px;align-items:center;gap:12px;min-height:36px;border-bottom:1px solid var(--rs-border);font-size:13px}
.rgd-bar{height:6px;border-radius:3px;background:var(--rs-hover);overflow:hidden}.rgd-bar span{display:block;height:100%;background:var(--rs-accent);opacity:.7;border-radius:3px}
.rgd-tag-fix{text-align:right}
.rgd-log-label{font-weight:600;color:var(--rs-fg)}
.rgd-log .rgd-row-actions{opacity:1}
.rgd-queue{outline:none;margin-top:4px}
.rgd-queue-head{display:flex;align-items:center;gap:14px;margin-bottom:14px}
.rgd-queue-progress{flex:1;height:4px;border-radius:2px;background:var(--rs-hover);overflow:hidden}.rgd-queue-progress span{display:block;height:100%;background:var(--rs-accent);transition:width .3s var(--rs-ease)}
.rgd-queue-card{border:1px solid var(--rs-border);border-radius:14px;background:var(--rs-surface);box-shadow:var(--rs-shadow);padding:22px 24px;animation:rs2-in .2s var(--rs-ease) both}
.rgd-queue-kind{display:flex;gap:8px;align-items:center;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--rs-muted)}
.rgd-queue-where{margin:6px 0 12px;font-size:18px;font-weight:600;color:var(--rs-fg)}
.rgd-queue-diff{border:1px solid var(--rs-border);border-radius:var(--rs-radius-sm);padding:2px 12px;background:var(--rs-surface-2);max-height:40vh;overflow:auto}
.rgd-queue-diff .rs2-change:last-child{border-bottom:0}
.rgd-queue-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:16px}
.rgd-queue-actions .rs2-keys{margin-left:6px}
.rgd-queue-actions .bp3-intent-primary .rs2-kbd{background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.35);color:#fff}
.rgd-queue-nav{margin-left:auto;font-size:12px;color:var(--rs-muted);display:flex;align-items:center;gap:6px}
.rgd-settings{padding:6px 0;max-width:560px}.rgd-settings textarea{font-family:inherit;margin-top:6px}
.rgd-settings-label{margin:14px 0 4px;font-weight:600}.rgd-rule{margin:0 4px 4px 0}
.rgd-settings-row{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.rgd-badge{position:absolute;top:1px;right:-3px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--rs-danger,#cd4246);color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;pointer-events:none;box-shadow:0 0 0 2px var(--rs-surface,#fff)}
.rgd-topbar{position:relative}
`;

export default defineExtension({
  id: 'roam-graph-doctor', prefix: 'rgd', title: ['Roam Suite：图谱医生', 'Roam Suite: Graph Doctor'], css,
  settings: SettingsPanel, changeLog: true,
  setup(ctx) {
    ctx.dispose(clearResult);
    const openDoctor = ctx.mainView('doctor', DoctorView);
    ctx.palette('打开图谱医生', 'Open Graph Doctor', () => openDoctor());
    ctx.pageMenu('检查此页面', 'Check this page', (_uid, title) => openDoctor(title));
    ctx.pageChips(PageChips);
    ctx.shortcuts([
      { keys: 'A', zh: '逐条处理：应用这一条', en: 'Review queue: apply this fix' },
      { keys: 'S', zh: '逐条处理：跳过', en: 'Review queue: skip' },
      { keys: 'I', zh: '逐条处理：忽略（以后不再列出）', en: 'Review queue: ignore from now on' },
      { keys: 'O', zh: '在侧栏查看位置', en: 'Open the location in the sidebar' },
      { keys: 'J K', zh: '下一条 / 上一条', en: 'Next / previous' },
      { keys: 'Esc', zh: '返回问题列表', en: 'Back to the list' },
    ]);

    const button = ctx.topbar('pulse', '图谱医生', 'Graph Doctor', () => openDoctor());
    const badge = document.createElement('span'); badge.className = 'rgd-badge'; badge.hidden = true;
    button?.parentElement?.append(badge);
    const showBadge = (s: Summary | null) => {
      badge.hidden = !s?.certain; badge.textContent = s?.certain ? String(Math.min(s.certain, 99)) : '';
      if (button) button.title = s ? ctx.t(`图谱医生 · 健康分 ${s.score}，${s.certain} 个确定问题`, `Graph Doctor · health ${s.score}, ${s.certain} certain problems`) : ctx.t('图谱医生', 'Graph Doctor');
    };
    showBadge(ctx.settings.get<Summary | null>('summary', null));
    const onSummary = (e: Event) => showBadge((e as CustomEvent<Summary>).detail);
    document.addEventListener('rgd:summary', onSummary);
    ctx.dispose(() => document.removeEventListener('rgd:summary', onSummary));

    const idle = (window as any).requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 4000));
    // A read-only scan once per load, when idle, gives the badge and page chips fresh data. Large graphs opt in.
    if (readOptions(ctx).dailyCheck ?? pageCount(ctx) <= LARGE_GRAPH_PAGES) {
      const handle = idle(() => { void diagnose(ctx, ctx.signal, () => {}).catch(() => {}); }, { timeout: 30_000 });
      ctx.dispose(() => ((window as any).cancelIdleCallback ?? clearTimeout)(handle));
    }

    spellingGuard(ctx);
    // Scripting and E2E entry points (removed on unload).
    (window as any).roamSuiteDoctor = { open: () => openDoctor(), sample: () => trySample(ctx), rescan: () => diagnose(ctx, ctx.signal, () => {}) };
    ctx.dispose(() => { delete (window as any).roamSuiteDoctor; });
  },
});

/**
 * Offers the established spelling for a page you just created, before the variant spreads. It looks at
 * the blocks you edit and the page you have open, so its cost does not grow with the graph.
 */
function spellingGuard(ctx: Ctx) {
  const own = new Set<string>();
  const onOwn = (e: Event) => { for (const t of (e as CustomEvent<string[]>).detail) own.add(t); };
  document.addEventListener('rs2:own-pages', onOwn);
  // Checks left per edited block: Roam saves the last words a moment after the cursor leaves.
  const edited = new Map<string, number>();
  const onFocus = (e: Event) => {
    const el = e.target as HTMLElement, uid = el.classList?.contains('rm-block-input') ? uidFromBlockId(el.id) : null;
    if (uid) edited.set(uid, 2);
  };
  document.addEventListener('focusin', onFocus); document.addEventListener('focusout', onFocus);
  let since = Date.now();
  const seen = new Set<string>();
  const tick = async () => {
    if (document.hidden || !readOptions(ctx).spellingGuard) { since = Date.now(); edited.clear(); return; }
    const from = since - 1500; since = Date.now();
    const uids = new Set(edited.keys());
    for (const [uid, left] of edited) if (left > 1) edited.set(uid, left - 1); else edited.delete(uid);
    const focused = ctx.api.ui.getFocusedBlock()?.['block-uid'], shown = await ctx.api.ui.mainWindow.getOpenPageOrBlockUid();
    for (const uid of [focused, shown]) if (uid) uids.add(uid);
    for (const { uid, title } of createdPages(ctx.api, uids, from)) {
      if (seen.has(uid) || own.has(title)) continue; seen.add(uid);
      const pages: { uid: string; title: string }[] = lastResult?.data.pages ?? (await ctx.api.data.async.q('[:find ?uid ?t :where [?p :node/title ?t] [?p :block/uid ?uid]]')).map(([u, t]: [string, string]) => ({ uid: u, title: t }));
      const refs = lastResult?.data.refCount ?? new Map<string, number>();
      const match = guardMatch({ uid, title }, pages.some((p: { uid: string }) => p.uid === uid) ? pages : [...pages, { uid, title }], refs);
      if (!match) continue;
      ctx.toast(ctx.t(`新页面 [[${title}]] 与已有的 [[${match.title}]] 只差大小写或单复数。`, `New page [[${title}]] differs from [[${match.title}]] only by case or plural.`), 'warning', {
        text: ctx.t(`改用 ${match.title}…`, `Use ${match.title}…`), icon: 'git-merge',
        onClick: async () => {
          const group = { key: '', canonical: match, variants: [{ uid, title }], references: {} };
          await ctx.writes.review(ctx.t(`改用 [[${match.title}]]`, `Use [[${match.title}]]`), liveMerge(ctx.api, group, ignoredTitles(ctx)), contentWarning(ctx, group));
        },
      }, 15000);
    }
  };
  const timer = window.setInterval(() => void tick().catch(() => {}), 4000);
  ctx.dispose(() => { clearInterval(timer); document.removeEventListener('rs2:own-pages', onOwn); document.removeEventListener('focusin', onFocus); document.removeEventListener('focusout', onFocus); });
}
