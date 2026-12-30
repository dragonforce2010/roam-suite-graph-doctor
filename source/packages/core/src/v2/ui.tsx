// Shared Blueprint UI for v2 extensions. Blueprint and React are Roam's own copies.
import React, { useEffect, useRef, useState } from 'react';
import { Button, Callout as BPCallout, Card as BPCard, Checkbox, Classes, Dialog as BPDialog, Icon, Tabs as BPTabs, Tag } from '@blueprintjs/core';

// Blueprint 3 typings predate React 18's explicit `children`; Roam ships Blueprint 3.
export const Dialog = BPDialog as unknown as React.ComponentType<any>;
export const Callout = BPCallout as unknown as React.ComponentType<any>;
export const Card = BPCard as unknown as React.ComponentType<any>;
export const Tabs = BPTabs as unknown as React.ComponentType<any>;
import { diffWords } from './model.ts';
import type { Change } from './model.ts';

export const v2Css = `
/* Design tokens: one look across the suite. Accent, text and surface follow Roam's real theme (set at runtime). */
.rs2-ui{--rs-accent:#2d72d2;--rs-accent-soft:color-mix(in srgb,var(--rs-accent) 13%,transparent);--rs-fg:#1c2127;--rs-muted:#5f6b7c;--rs-subtle:#8f99a8;
  --rs-border:rgba(17,20,24,.09);--rs-border-strong:rgba(17,20,24,.16);--rs-surface:#fff;--rs-surface-2:#f6f7f9;--rs-hover:rgba(143,153,168,.14);
  --rs-danger:#cd4246;--rs-danger-soft:rgba(205,66,70,.1);--rs-success:#238551;--rs-success-soft:rgba(35,133,81,.12);--rs-warning:#c87619;--rs-warning-soft:rgba(200,118,25,.12);
  --rs-radius:10px;--rs-radius-sm:6px;--rs-shadow:0 1px 2px rgba(17,20,24,.05),0 4px 14px rgba(17,20,24,.05);--rs-shadow-pop:0 16px 48px rgba(17,20,24,.18),0 2px 8px rgba(17,20,24,.08);
  --rs-ease:cubic-bezier(.2,.8,.2,1);--rs-fast:.16s;font-variant-numeric:tabular-nums}
.bp3-dark.rs2-ui,.bp3-dark .rs2-ui{--rs-fg:#e5e8eb;--rs-muted:#abb3bf;--rs-subtle:#8f99a8;--rs-border:rgba(255,255,255,.09);--rs-border-strong:rgba(255,255,255,.17);
  --rs-surface:#252a31;--rs-surface-2:#2f343c;--rs-hover:rgba(171,179,191,.13);--rs-danger:#fa999c;--rs-danger-soft:rgba(250,153,156,.12);--rs-success:#72ca9b;--rs-success-soft:rgba(114,202,155,.13);--rs-warning:#fbb360;--rs-warning-soft:rgba(251,179,96,.13);
  --rs-shadow:0 1px 2px rgba(0,0,0,.3),0 4px 14px rgba(0,0,0,.2);--rs-shadow-pop:0 16px 48px rgba(0,0,0,.45),0 2px 8px rgba(0,0,0,.3)}
@media (prefers-reduced-motion:reduce){.rs2-ui,.rs2-ui *{transition:none!important;animation:none!important}}
@keyframes rs2-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.rs2-in{animation:rs2-in .18s var(--rs-ease) both}
.rs2-kbd{display:inline-block;min-width:18px;padding:0 5px;border:1px solid var(--rs-border-strong);border-bottom-width:2px;border-radius:4px;font:600 11px/16px ui-monospace,SFMono-Regular,Menlo,monospace;text-align:center;color:var(--rs-muted);background:var(--rs-surface-2)}
.rs2-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:12px;border:1px solid var(--rs-border);background:var(--rs-surface);color:var(--rs-muted)!important;font-size:12px;font-weight:500;cursor:pointer;transition:background var(--rs-fast),border-color var(--rs-fast),color var(--rs-fast)}
.rs2-chip:hover{background:var(--rs-hover);color:var(--rs-fg)!important}
.rs2-chip.is-warning{color:var(--rs-warning)!important;border-color:color-mix(in srgb,var(--rs-warning) 35%,transparent);background:var(--rs-warning-soft)}
.rs2-chip.is-danger{color:var(--rs-danger)!important;border-color:color-mix(in srgb,var(--rs-danger) 35%,transparent);background:var(--rs-danger-soft)}
.rs2-chip.is-success{color:var(--rs-success)!important;border-color:color-mix(in srgb,var(--rs-success) 30%,transparent);background:var(--rs-success-soft)}
.rs2-page-chips{display:flex;flex-wrap:wrap;gap:6px;margin:-6px 0 14px}
.rs2-dock{position:fixed;z-index:20;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;box-shadow:var(--rs-shadow-pop);background:var(--rs-surface);color:var(--rs-fg);border:1px solid var(--rs-border);min-width:280px;min-height:40px;animation:rs2-in .18s var(--rs-ease) both;transition:left .18s var(--rs-ease),top .18s var(--rs-ease)}
.rs2-dock.is-dragging{transition:none}
.rs2-dock-head{display:flex;align-items:center;gap:4px;height:40px;padding:0 6px 0 14px;cursor:grab;user-select:none;font-weight:600;font-size:13px;letter-spacing:.01em}
.rs2-dock-head:active{cursor:grabbing}
.rs2-dock.is-open .rs2-dock-head{border-bottom:1px solid var(--rs-border)}
.rs2-dock-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs2-dock-mini{display:flex;align-items:center;gap:4px;min-width:0}
.rs2-dock-body{flex:1;overflow:auto;padding:12px 14px}
.rs2-dock-resize{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 55%,var(--rs-border-strong) 55%,var(--rs-border-strong) 62%,transparent 62%,transparent 72%,var(--rs-border-strong) 72%,var(--rs-border-strong) 79%,transparent 79%)}
.rs2-change{display:flex;gap:10px;align-items:baseline;border-bottom:1px solid var(--rs-border);padding:9px 2px;font-size:13px;line-height:1.55;overflow-wrap:anywhere}
.rs2-change>.bp3-tag{flex:0 0 auto}
.rs2-del{background:var(--rs-danger-soft);color:var(--rs-danger);text-decoration:line-through;text-decoration-thickness:1px;border-radius:3px;padding:0 2px}
.rs2-add{background:var(--rs-success-soft);color:var(--rs-success);border-radius:3px;padding:0 2px}
.rs2-warning{display:flex;gap:8px;align-items:flex-start;margin:8px 0;padding:8px 10px;border-radius:var(--rs-radius-sm);background:var(--rs-warning-soft);color:var(--rs-fg);font-size:12px;line-height:1.5}.rs2-warning .bp3-icon{color:var(--rs-warning);margin-top:3px}
.rs2-changes{max-height:52vh;overflow:auto;margin:6px 0 10px}
.rs2-note{display:flex;gap:8px;align-items:center;color:var(--rs-muted);font-size:12px;margin:0 0 6px}
.rs2-shortcuts{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;align-items:center;font-size:13px}
.rs2-shortcuts .rs2-keys{display:flex;gap:4px;justify-content:flex-end}
.rs2-crash{display:flex;align-items:center;gap:8px;margin:8px 0;padding:10px 12px;border-radius:var(--rs-radius-sm);background:var(--rs-danger-soft);color:var(--rs-danger);font-size:13px}
.rs2-crash.is-compact{display:inline-flex;margin:0;padding:2px 8px;font-size:12px}
.rs2-crash-msg{margin-left:6px;opacity:.75;font-size:12px}
.rs2-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:8px;padding:28px 16px;color:var(--rs-muted)}
.rs2-empty h4{margin:4px 0 0;color:var(--rs-fg);font-size:15px;font-weight:600}
.rs2-empty p{margin:0;max-width:420px;line-height:1.55}
.rs2-empty .rs2-empty-icon{width:52px;height:52px;border-radius:16px;display:grid;place-items:center;background:var(--rs-accent-soft);color:var(--rs-accent)}
`;
type T = (zh: string, en: string) => string;
export interface DockState { x: number; y: number; w: number; h: number; collapsed: boolean }

export function Dock({ title, initial, t, onChange, onClose, mini, children }: { title: () => string; initial: DockState; t: T; onChange(s: DockState): void; onClose(): void; mini?: React.ReactNode; children: React.ReactNode }) {
  const SNAP = 28;
  const place = (s: DockState): DockState => {
    // Narrow windows (tablets, Roam on a phone): a full-width sheet along the bottom instead of a floating panel.
    if (window.innerWidth < 900) {
      const vh0 = window.innerHeight - ((window as any).__rs2ReserveBottom ?? 0);
      const h0 = Math.min(Math.max(160, s.h), Math.round(vh0 * 0.55));
      return { ...s, x: 8, w: window.innerWidth - 16, h: h0, y: s.collapsed ? vh0 - 48 : vh0 - h0 - 8 };
    }
    const w = Math.min(Math.max(280, s.w), window.innerWidth - 16), h = Math.min(Math.max(160, s.h), window.innerHeight - ((window as any).__rs2ReserveBottom ?? 0) - 16);
    let x = s.x < 0 ? window.innerWidth - w - 16 : Math.min(Math.max(8, s.x), window.innerWidth - w - 8);
    // Default above Roam's own bottom-right floating toolbar.
    // A host page may reserve space at the bottom (the media recorder does); none otherwise.
    const vh = window.innerHeight - ((window as any).__rs2ReserveBottom ?? 0);
    let y = s.y < 0 ? vh - h - 76 : Math.min(Math.max(48, s.y), vh - 48);
    // Near an edge, snap flush to it so the dock sits tidily beside the page.
    if (window.innerWidth - (x + w) < SNAP) x = window.innerWidth - w - 8;
    if (x < SNAP) x = 8;
    if (!s.collapsed && vh - (y + h) < SNAP) y = vh - h - 8;
    // Never let an open dock hang off the bottom of the window.
    if (!s.collapsed) y = Math.max(48, Math.min(y, vh - h - 8));
    return { ...s, x, y, w, h };
  };
  const [state, setState] = useState(() => place(initial));
  const [dragging, setDragging] = useState(false);
  const ref = useRef(state); ref.current = state;
  useEffect(() => { const onResize = () => setState(s => place(s)); window.addEventListener('resize', onResize); return () => window.removeEventListener('resize', onResize); }, []);
  const drag = (mode: 'move' | 'size') => (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, a') && mode === 'move') return;
    e.preventDefault(); setDragging(true);
    const start = { px: e.clientX, py: e.clientY, ...ref.current };
    const move = (ev: PointerEvent) => setState(place(mode === 'move'
      ? { ...start, x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py }
      : { ...start, w: start.w + ev.clientX - start.px, h: start.h + ev.clientY - start.py }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setDragging(false); onChange(ref.current); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const toggle = () => { const next = place({ ...state, collapsed: !state.collapsed }); setState(next); onChange(next); };
  const open = !state.collapsed;
  return (
    <section className={`rs2-dock dont-unfocus-block${open ? ' is-open' : ''}${dragging ? ' is-dragging' : ''}`} role="dialog" aria-label={title()} style={{ left: state.x, top: state.y, width: state.w, height: open ? state.h : undefined }}>
      <header className="rs2-dock-head" onPointerDown={drag('move')} onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button')) toggle(); }}>
        <span className="rs2-dock-title">{title()}</span>
        {!open && mini && <span className="rs2-dock-mini" onPointerDown={e => e.stopPropagation()}>{mini}</span>}
        <Button minimal small icon={open ? 'minimize' : 'maximize'} title={open ? t('收起为迷你条', 'Collapse to a mini bar') : t('展开', 'Expand')} aria-label={open ? t('收起', 'Collapse') : t('展开', 'Expand')} onClick={toggle} />
        <Button minimal small icon="cross" title={t('关闭', 'Close')} aria-label={t('关闭', 'Close')} onClick={onClose} />
      </header>
      {/* Collapsing only hides the body: taking a playing iframe out of the page would unload it. */}
      <div className="rs2-dock-body" style={open ? undefined : { display: 'none' }}>{children}</div>
      {open && <div className="rs2-dock-resize" onPointerDown={drag('size')} aria-hidden />}
    </section>
  );
}

export const Kbd = ({ children }: { children: React.ReactNode }) => <kbd className="rs2-kbd">{children}</kbd>;
export const Keys = ({ keys }: { keys: string }) => <span className="rs2-keys">{keys.split(' ').map((k, i) => <Kbd key={i}>{k}</Kbd>)}</span>;

export interface Shortcut { keys: string; zh: string; en: string }
export function ShortcutSheet({ t, title, items, onClose }: { t: T; title: string; items: readonly Shortcut[]; onClose(): void }) {
  return (
    <Dialog isOpen usePortal={false} onClose={onClose} icon="key-command" title={title} style={{ width: 'min(460px, 94vw)' }}>
      <div className={Classes.DIALOG_BODY}><div className="rs2-shortcuts">{items.map(s => <React.Fragment key={s.keys}><Keys keys={s.keys} /><span>{t(s.zh, s.en)}</span></React.Fragment>)}</div></div>
    </Dialog>
  );
}

export function Chip({ intent, icon, children, title, onClick }: { intent?: 'warning' | 'danger' | 'success'; icon?: string; children: React.ReactNode; title?: string; onClick?(e: React.MouseEvent): void }) {
  return <button type="button" className={`rs2-chip rs2-in${intent ? ` is-${intent}` : ''}`} title={title} onClick={onClick}>{icon && <Icon icon={icon as any} iconSize={12} />}{children}</button>;
}

export function Diff({ before, after }: { before: string; after: string }) {
  return <span>{diffWords(before, after).map((p, i) => <span key={i} className={p.op === 'del' ? 'rs2-del' : p.op === 'add' ? 'rs2-add' : undefined}>{p.text}</span>)}</span>;
}

export function ChangeLine({ change, t, withContent }: { change: Change; t: T; withContent?: boolean }) {
  switch (change.kind) {
    case 'update': return <div className="rs2-change"><Tag minimal>{t('修改', 'Edit')}</Tag> <Diff before={change.before} after={change.after} /></div>;
    case 'create': return <div className="rs2-change"><Tag minimal intent="success">{t('新增', 'Add')}</Tag> <span className="rs2-add">{change.string}</span></div>;
    case 'delete': return <div className="rs2-change"><Tag minimal intent="danger">{t('删除', 'Delete')}</Tag> <span className="rs2-del">{change.snapshot.string}</span>{change.snapshot.children.length ? <span className={Classes.TEXT_MUTED}> {t(`（含 ${change.snapshot.children.length} 个子块）`, ` (with ${change.snapshot.children.length} child blocks)`)}</span> : null}</div>;
    case 'move': return <div className="rs2-change"><Tag minimal>{t('移动', 'Move')}</Tag> {t('块移动到新位置', 'Block moves to a new position')}</div>;
    case 'rename-page': return <div className="rs2-change"><Tag minimal intent="warning">{t('页面改名', 'Rename page')}</Tag> <Diff before={change.before} after={change.after} /></div>;
    case 'delete-page': return <div className="rs2-change"><Tag minimal intent="danger">{withContent ? t('删除页面', 'Delete page') : t('删除空页面', 'Delete empty page')}</Tag> <span className="rs2-del">{change.title}</span></div>;
    case 'create-page': return <div className="rs2-change"><Tag minimal intent="success">{t('新建页面', 'Create page')}</Tag> <span className="rs2-add">{change.title}</span></div>;
  }
}

const SHOWN = 200;
export function ChangePreview({ t, label, changes, note, warning, confirmLabel, needsConfirm, onApply, onCancel }: { t: T; label: string; changes: Change[]; note: string; warning?: string; confirmLabel?: string; needsConfirm: boolean; onApply(): Promise<void>; onCancel(): void }) {
  const [checked, setChecked] = useState(!needsConfirm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const apply = async () => { setBusy(true); setError(''); try { await onApply(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); } };
  return (
    <Dialog isOpen usePortal={false} onClose={busy ? undefined : onCancel} title={label} icon="eye-open" style={{ width: 'min(760px, 94vw)' }}>
      <div className={Classes.DIALOG_BODY}>
        <p className="rs2-note"><Icon icon={confirmLabel ? 'warning-sign' : 'undo'} iconSize={12} />{note}</p>
        {warning && <p className="rs2-warning"><Icon icon="warning-sign" iconSize={12} />{warning}</p>}
        <div className="rs2-changes">{changes.slice(0, SHOWN).map((c, i) => <ChangeLine key={i} change={c} t={t} withContent={!!confirmLabel} />)}</div>
        {changes.length > SHOWN && <p className={Classes.TEXT_MUTED}>{t(`另有 ${changes.length - SHOWN} 项未显示。`, `${changes.length - SHOWN} more not shown.`)}</p>}
        {needsConfirm && <Checkbox checked={checked} onChange={e => setChecked((e.target as HTMLInputElement).checked)} label={t(`我已检查这 ${changes.length} 项修改`, `I have reviewed these ${changes.length} changes`)} />}
        {error && <Callout intent="danger">{error}</Callout>}
      </div>
      <div className={Classes.DIALOG_FOOTER}><div className={Classes.DIALOG_FOOTER_ACTIONS}>
        <Button onClick={onCancel} disabled={busy}>{t('取消', 'Cancel')}</Button>
        <Button intent={confirmLabel ? 'danger' : 'primary'} onClick={apply} loading={busy} disabled={!checked}>{confirmLabel ?? t(`应用 ${changes.length} 项`, `Apply ${changes.length}`)}</Button>
      </div></div>
    </Dialog>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return <div className="rs2-empty rs2-in"><div className="rs2-empty-icon"><Icon icon={icon as any} iconSize={24} /></div><h4>{title}</h4>{children}</div>;
}

/**
 * Keeps an extension's failure local. Views mounted by Roam's own React would otherwise take the
 * whole app down (seen in Roam: one bad render showed "Roam wasn't built in a day").
 */
export class Boundary extends React.Component<{ t: T; children: React.ReactNode; compact?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Roam Suite]', error); }
  render() {
    const { error } = this.state; const { t, compact } = this.props;
    if (!error) return this.props.children;
    return (
      <div className={`rs2-crash${compact ? ' is-compact' : ''}`} role="alert">
        <Icon icon="error" iconSize={compact ? 12 : 16} />
        <span>{t('这里出了点问题，Roam 不受影响。', 'Something went wrong here; Roam is unaffected.')}<span className="rs2-crash-msg">{error.message}</span></span>
        <Button small minimal icon="refresh" onClick={() => this.setState({ error: null })}>{t('重试', 'Retry')}</Button>
      </div>
    );
  }
}
