import { defineExtension } from '../../core/src/v2/runtime.tsx';
import { diagnose, DoctorView, SettingsPanel } from './doctor.tsx';
import type { Summary } from './doctor.tsx';

const css = `
.rgd-main{height:100%;overflow:auto}
.rgd-view{max-width:980px;margin:0 auto;padding:28px 24px 80px;color:var(--rs2-fg,inherit)}
.rgd-view h1.bp3-heading,.rgd-view strong{color:inherit}
.rgd-head{display:flex;align-items:center;gap:18px;margin-bottom:8px}
.rgd-title{flex:1;min-width:0}.rgd-title h1{margin:0}.rgd-title p{margin:4px 0 0}
.rgd-score{width:72px;height:72px;border-radius:50%;display:grid;place-items:center;font-size:26px;font-weight:700;border:4px solid #8a9ba8;flex:0 0 72px}
.rgd-score.good{border-color:#0f9960;color:#0d8050}.rgd-score.fair{border-color:#d99e0b;color:#bf7326}.rgd-score.poor{border-color:#db3737;color:#c23030}
.bp3-dark .rgd-score.good{color:#3dcc91}.bp3-dark .rgd-score.fair{color:#ffc940}.bp3-dark .rgd-score.poor{color:#ff7373}
.rgd-scope{margin-left:10px;vertical-align:middle}
.rgd-progress{margin:10px 0}
.rgd-sections{display:flex;flex-direction:column;gap:10px;margin-top:6px}
.rgd-section{padding:0!important}
.rgd-section-head{display:flex;align-items:center;gap:8px;padding:12px 14px;cursor:pointer}
.rgd-hint{flex:1;min-width:0;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rgd-actions{display:flex;gap:6px}
.rgd-section-body{padding:0 14px 12px;border-top:1px solid rgba(16,22,26,.1)}
.bp3-dark .rgd-section-body{border-top-color:rgba(255,255,255,.1)}
.rgd-row{display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid rgba(16,22,26,.06)}
.bp3-dark .rgd-row{border-bottom-color:rgba(255,255,255,.06)}
.rgd-row-main{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:6px;align-items:center;overflow-wrap:anywhere}
.rgd-snippet{opacity:.75;font-size:13px}
.rgd-filter{margin:10px 0;max-width:320px}
.rgd-table{width:100%;margin-top:6px}
.rgd-settings{padding:6px 0;max-width:520px}.rgd-settings textarea{font-family:inherit;margin-top:6px}
.rgd-badge{position:absolute;top:0;right:-2px;min-width:15px;height:15px;padding:0 3px;border-radius:8px;background:#db3737;color:#fff;font-size:10px;line-height:15px;text-align:center;pointer-events:none}
.rgd-topbar{position:relative}
`;

export default defineExtension({
  id: 'roam-graph-doctor', prefix: 'rgd', title: ['Roam Suite：图谱医生', 'Roam Suite: Graph Doctor'], css,
  settings: SettingsPanel,
  setup(ctx) {
    const openDoctor = ctx.mainView('doctor', DoctorView);
    ctx.palette('打开图谱医生', 'Open Graph Doctor', () => openDoctor());
    ctx.pageMenu('检查此页面', 'Check this page', (_uid, title) => openDoctor(title));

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

    // At most one background check per day, when the browser is idle; keeps the badge honest.
    const last = ctx.settings.get<Summary | null>('summary', null)?.at ?? 0;
    if (ctx.settings.get('dailyCheck', true) && Date.now() - last > 86_400_000) {
      const controller = new AbortController();
      const idle = (window as any).requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 4000));
      const handle = idle(() => { void diagnose(ctx, controller.signal, () => {}).catch(() => {}); }, { timeout: 30_000 });
      ctx.dispose(() => { controller.abort(); ((window as any).cancelIdleCallback ?? clearTimeout)(handle); });
    }
  },
});
