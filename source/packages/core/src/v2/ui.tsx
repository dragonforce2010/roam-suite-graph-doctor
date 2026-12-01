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
.rs2-dock{position:fixed;z-index:20;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;box-shadow:0 12px 40px rgba(16,22,26,.28);background:#fff;color:#182026;min-width:280px;min-height:44px}
.bp3-dark .rs2-dock,.bp3-dark.rs2-dock{background:#253038;color:#e1e8ed}
.rs2-dock-head{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 12px;cursor:move;user-select:none;border-bottom:1px solid rgba(16,22,26,.12);font-weight:600}
.bp3-dark .rs2-dock-head{border-bottom-color:rgba(255,255,255,.12)}
.rs2-dock-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs2-dock-body{flex:1;overflow:auto;padding:10px 12px}
.rs2-dock-resize{position:absolute;right:0;bottom:0;width:14px;height:14px;cursor:nwse-resize}
.rs2-change{border-bottom:1px solid rgba(16,22,26,.1);padding:8px 0;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
.bp3-dark .rs2-change{border-bottom-color:rgba(255,255,255,.1)}
.rs2-del{background:rgba(219,55,55,.18);text-decoration:line-through}
.rs2-add{background:rgba(15,153,96,.22)}
.rs2-changes{max-height:52vh;overflow:auto;margin:10px 0}
`;

type T = (zh: string, en: string) => string;
export interface DockState { x: number; y: number; w: number; h: number; collapsed: boolean }

export function Dock({ title, initial, t, onChange, onClose, children }: { title: () => string; initial: DockState; t: T; onChange(s: DockState): void; onClose(): void; children: React.ReactNode }) {
  const place = (s: DockState): DockState => {
    const w = Math.min(Math.max(280, s.w), window.innerWidth - 16), h = Math.min(Math.max(160, s.h), window.innerHeight - 16);
    const x = s.x < 0 ? window.innerWidth - w - 24 : Math.min(Math.max(8, s.x), window.innerWidth - w - 8);
    // Default above Roam's own bottom-right floating toolbar.
    const y = s.y < 0 ? window.innerHeight - h - 76 : Math.min(Math.max(48, s.y), window.innerHeight - 52);
    return { ...s, x, y, w, h };
  };
  const [state, setState] = useState(() => place(initial));
  const ref = useRef(state); ref.current = state;
  useEffect(() => { const onResize = () => setState(s => place(s)); window.addEventListener('resize', onResize); return () => window.removeEventListener('resize', onResize); }, []);
  const drag = (mode: 'move' | 'size') => (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button') && mode === 'move') return;
    e.preventDefault();
    const start = { px: e.clientX, py: e.clientY, ...ref.current };
    const move = (ev: PointerEvent) => setState(place(mode === 'move'
      ? { ...start, x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py }
      : { ...start, w: start.w + ev.clientX - start.px, h: start.h + ev.clientY - start.py }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); onChange(ref.current); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const toggle = () => { const next = { ...state, collapsed: !state.collapsed }; setState(next); onChange(next); };
  return (
    <section className="rs2-dock dont-unfocus-block" role="dialog" aria-label={title()} style={{ left: state.x, top: state.y, width: state.w, height: state.collapsed ? undefined : state.h }}>
      <header className="rs2-dock-head" onPointerDown={drag('move')} onDoubleClick={toggle}>
        <span className="rs2-dock-title">{title()}</span>
        <Button minimal small icon={state.collapsed ? 'chevron-up' : 'chevron-down'} title={state.collapsed ? t('展开', 'Expand') : t('收起', 'Collapse')} aria-label={state.collapsed ? t('展开', 'Expand') : t('收起', 'Collapse')} onClick={toggle} />
        <Button minimal small icon="cross" title={t('关闭', 'Close')} aria-label={t('关闭', 'Close')} onClick={onClose} />
      </header>
      {!state.collapsed && <div className="rs2-dock-body">{children}</div>}
      {!state.collapsed && <div className="rs2-dock-resize" onPointerDown={drag('size')} />}
    </section>
  );
}

export function Diff({ before, after }: { before: string; after: string }) {
  return <span>{diffWords(before, after).map((p, i) => <span key={i} className={p.op === 'del' ? 'rs2-del' : p.op === 'add' ? 'rs2-add' : undefined}>{p.text}</span>)}</span>;
}

export function ChangeLine({ change, t }: { change: Change; t: T }) {
  switch (change.kind) {
    case 'update': return <div className="rs2-change"><Tag minimal>{t('修改', 'Edit')}</Tag> <Diff before={change.before} after={change.after} /></div>;
    case 'create': return <div className="rs2-change"><Tag minimal intent="success">{t('新增', 'Add')}</Tag> <span className="rs2-add">{change.string}</span></div>;
    case 'delete': return <div className="rs2-change"><Tag minimal intent="danger">{t('删除', 'Delete')}</Tag> <span className="rs2-del">{change.snapshot.string}</span>{change.snapshot.children.length ? <span className={Classes.TEXT_MUTED}> {t(`（含 ${change.snapshot.children.length} 个子块）`, ` (with ${change.snapshot.children.length} child blocks)`)}</span> : null}</div>;
    case 'move': return <div className="rs2-change"><Tag minimal>{t('移动', 'Move')}</Tag> {t('块移动到新位置', 'Block moves to a new position')}</div>;
    case 'rename-page': return <div className="rs2-change"><Tag minimal intent="warning">{t('页面改名', 'Rename page')}</Tag> <Diff before={change.before} after={change.after} /></div>;
    case 'delete-page': return <div className="rs2-change"><Tag minimal intent="danger">{t('删除空页面', 'Delete empty page')}</Tag> <span className="rs2-del">{change.title}</span></div>;
    case 'create-page': return <div className="rs2-change"><Tag minimal intent="success">{t('新建页面', 'Create page')}</Tag> <span className="rs2-add">{change.title}</span></div>;
  }
}

const SHOWN = 200;
export function ChangePreview({ t, label, changes, needsConfirm, onApply, onCancel }: { t: T; label: string; changes: Change[]; needsConfirm: boolean; onApply(): Promise<void>; onCancel(): void }) {
  const [checked, setChecked] = useState(!needsConfirm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const apply = async () => { setBusy(true); setError(''); try { await onApply(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); } };
  return (
    <Dialog isOpen usePortal={false} onClose={busy ? undefined : onCancel} title={label} icon="eye-open" style={{ width: 'min(760px, 94vw)' }}>
      <div className={Classes.DIALOG_BODY}>
        <Callout intent="primary" icon="undo">{t('先预览再应用。应用后可在“修改记录”里一键撤销。', 'Review before applying. You can undo this from the change log afterwards.')}</Callout>
        <div className="rs2-changes">{changes.slice(0, SHOWN).map((c, i) => <ChangeLine key={i} change={c} t={t} />)}</div>
        {changes.length > SHOWN && <p className={Classes.TEXT_MUTED}>{t(`另有 ${changes.length - SHOWN} 项未显示。`, `${changes.length - SHOWN} more not shown.`)}</p>}
        {needsConfirm && <Checkbox checked={checked} onChange={e => setChecked((e.target as HTMLInputElement).checked)} label={t(`我已检查这 ${changes.length} 项修改`, `I have reviewed these ${changes.length} changes`)} />}
        {error && <Callout intent="danger">{error}</Callout>}
      </div>
      <div className={Classes.DIALOG_FOOTER}><div className={Classes.DIALOG_FOOTER_ACTIONS}>
        <Button onClick={onCancel} disabled={busy}>{t('取消', 'Cancel')}</Button>
        <Button intent="primary" onClick={apply} loading={busy} disabled={!checked}>{t(`应用 ${changes.length} 项`, `Apply ${changes.length}`)}</Button>
      </div></div>
    </Dialog>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: React.ReactNode }) {
  return <div className="bp3-non-ideal-state" style={{ padding: 24 }}><div className="bp3-non-ideal-state-visual"><Icon icon={icon as any} iconSize={40} /></div><h4 className={Classes.HEADING}>{title}</h4>{children}</div>;
}
