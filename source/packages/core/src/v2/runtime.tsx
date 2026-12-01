// v2 runtime: Roam-native entry points, inline components, a non-modal dock, theme following
// and the safe-write layer (preview → apply → log → undo). Everything registered here is
// disposed on unload in reverse order.
import React from 'react';
import ReactDOM from 'react-dom';
import { Classes, Position, Toaster } from '@blueprintjs/core';
import type { IToaster, Intent } from '@blueprintjs/core';
import { blockCount, componentArgs, CONFIRM_THRESHOLD, expandRestores, inverse, isDarkBackground, pushRecord, uidFromBlockId } from './model.ts';
import type { BlockSnapshot, Change, ChangeRecord } from './model.ts';
import { ChangePreview, Dock, v2Css } from './ui.tsx';

type Api = any;
export interface Settings { get<T>(key: string, fallback: T): T; set(key: string, value: unknown): Promise<void> }
export interface InlineProps { blockUid: string; args: string[]; ctx: Ctx; index: number }
export interface Ctx {
  id: string; prefix: string; api: Api; settings: Settings;
  t(zh: string, en: string): string;
  dispose(fn: () => void): void;
  palette(zh: string, en: string, run: () => unknown): void;
  slash(zh: string, en: string, run: (blockUid: string | null) => unknown): void;
  blockMenu(zh: string, en: string, run: (blockUid: string) => unknown): void;
  pageMenu(zh: string, en: string, run: (pageUid: string, title: string) => unknown): void;
  topbar(icon: string, zh: string, en: string, run: (anchor: HTMLElement) => unknown): HTMLElement | null;
  inline(name: string, Component: React.ComponentType<InlineProps>, options?: { inline?: boolean }): void;
  mainView(viewId: string, Component: React.ComponentType<{ ctx: Ctx; args: unknown[] }>): (...args: unknown[]) => void;
  dock(dockId: string, title: () => string, Component: React.ComponentType<{ ctx: Ctx; close: () => void }>): { open(): void; close(): void; isOpen(): boolean };
  mount(host: HTMLElement, node: React.ReactNode): () => void;
  /** Opens a page or block; closes a component view first, which otherwise keeps the main window (seen in Roam). */
  navigate(uid: string, sidebar?: boolean): Promise<void>;
  toast(message: string, intent?: Intent): void;
  dark(): boolean;
  writes: SafeWrites;
}
export interface SafeWrites {
  /** Shows the preview; resolves true after the changes were applied and logged. */
  review(label: string, changes: Change[]): Promise<ChangeRecord | null>;
  apply(label: string, changes: Change[]): Promise<ChangeRecord>;
  undo(recordId: string): Promise<{ undone: number; conflicts: number }>;
  log(): ChangeRecord[];
  snapshot(uid: string): BlockSnapshot | null;
}
export interface ExtensionDefinition { id: string; prefix: string; title: [string, string]; css?: string; setup(ctx: Ctx): void | Promise<void>; settings?: React.ComponentType<{ ctx: Ctx }> }

const live = (globalThis as any).__roamSuiteV2 ??= new Map<string, () => void>();

export function defineExtension(def: ExtensionDefinition) {
  let disposers: (() => void)[] = [];
  const unload = () => { const list = disposers; disposers = []; for (const fn of list.reverse()) { try { fn(); } catch { /* keep disposing */ } } live.delete(def.id); };
  return {
    async onload({ extensionAPI }: { extensionAPI: any }) {
      live.get(def.id)?.(); unload(); live.set(def.id, unload);
      const api: Api = (globalThis as any).roamAlphaAPI;
      const dispose = (fn: () => void) => { disposers.push(fn); };
      const pending = new Map<string, unknown>();
      const settings: Settings = {
        get<T>(key: string, fallback: T): T { const v = pending.has(key) ? pending.get(key) : extensionAPI.settings.get(key); return (v == null ? fallback : v) as T; },
        async set(key, value) { pending.set(key, value); try { await extensionAPI.settings.set(key, value); } finally { pending.delete(key); } },
      };
      const t = (zh: string, en: string) => (settings.get('language', navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en') === 'zh' ? zh : en);
      const label = (zh: string, en: string) => `${def.title[1].replace(/^Roam Suite: /, '')}: ${t(zh, en)}`;
      const guard = (run: () => unknown) => async () => { try { await run(); } catch (e) { ctx.toast(`${t('操作失败', 'Something went wrong')}: ${e instanceof Error ? e.message : String(e)}`, 'danger'); } };

      const style = document.createElement('style'); style.id = `${def.prefix}-v2`; style.textContent = v2Css + (def.css ?? ''); document.head.append(style); dispose(() => style.remove());
      // Theme: follow Roam's actual background, not the OS setting.
      const roots = new Set<HTMLElement>();
      let darkNow = false;
      const readDark = () => {
        if (document.body.classList.contains('bp3-dark')) return true;
        const chain = [document.querySelector('.roam-body-main'), document.querySelector('.roam-app'), document.querySelector('.roam-main'), document.body, document.documentElement].filter(Boolean) as Element[];
        return isDarkBackground(chain.map(el => getComputedStyle(el).backgroundColor));
      };
      const applyTheme = () => {
        darkNow = readDark();
        const source = document.querySelector('.roam-body-main') ?? document.body;
        const fg = getComputedStyle(source).color;
        for (const r of roots) { r.classList.toggle(Classes.DARK, darkNow); r.style.setProperty('--rs2-fg', fg); }
      };
      const themeObserver = new MutationObserver(() => applyTheme());
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
      const themeTimer = window.setInterval(applyTheme, 2500);
      dispose(() => { themeObserver.disconnect(); clearInterval(themeTimer); });
      applyTheme();
      const root = (cls: string) => { const el = document.createElement('div'); el.className = `${def.prefix}-root ${cls}`; roots.add(el); applyTheme(); return el; };

      const mount = (host: HTMLElement, node: React.ReactNode) => {
        const r = (ReactDOM as any).createRoot ? (ReactDOM as any).createRoot(host) : null;
        if (r) r.render(node); else (ReactDOM as any).render(node, host);
        let done = false;
        const off = () => { if (done) return; done = true; try { r ? r.unmount() : (ReactDOM as any).unmountComponentAtNode(host); } catch { /* already gone */ } };
        dispose(off);
        return off;
      };

      let toaster: IToaster | null = null;
      dispose(() => { toaster?.clear(); document.querySelectorAll(`.${def.prefix}-toaster`).forEach(n => n.remove()); });

      // Safe writes
      const logKey = 'change-log';
      const snapshot = (uid: string): BlockSnapshot | null => {
        const p = api.pull('[:block/uid :block/string :block/open :block/heading :block/order {:block/children ...}]', [':block/uid', uid]);
        if (!p) return null;
        const walk = (b: any): BlockSnapshot => ({ uid: b[':block/uid'], string: b[':block/string'] ?? '', open: b[':block/open'], heading: b[':block/heading'], children: [...(b[':block/children'] ?? [])].sort((x: any, y: any) => (x[':block/order'] ?? 0) - (y[':block/order'] ?? 0)).map(walk) });
        return walk(p);
      };
      const run = async (c: Change) => {
        switch (c.kind) {
          case 'update': await api.data.block.update({ block: { uid: c.uid, string: c.after } }); break;
          case 'create': await api.data.block.create({ location: { 'parent-uid': c.parent, order: c.order }, block: { uid: c.uid, string: c.string } }); break;
          case 'delete': await api.data.block.delete({ block: { uid: c.snapshot.uid } }); break;
          case 'move': await api.data.block.move({ location: { 'parent-uid': c.to.parent, order: c.to.order }, block: { uid: c.uid } }); break;
          case 'rename-page': await api.data.page.update({ page: { uid: c.uid, title: c.after } }); break;
          case 'delete-page': await api.data.page.delete({ page: { uid: c.uid } }); break;
          case 'create-page': await api.data.page.create({ page: { uid: c.uid, title: c.title } }); break;
        }
      };
      const writes: SafeWrites = {
        log: () => settings.get<ChangeRecord[]>(logKey, []),
        snapshot,
        async apply(labelText, changes) {
          const record: ChangeRecord = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label: labelText, at: Date.now(), changes };
          // Log first: if the tab dies mid-way, the record still describes what may have run.
          await settings.set(logKey, pushRecord(writes.log(), record));
          for (const c of changes) await run(c);
          return record;
        },
        review(labelText, changes) {
          if (!changes.length) { ctx.toast(t('没有需要修改的内容。', 'Nothing to change.')); return Promise.resolve(null); }
          return new Promise(resolve => {
            const host = root('rs2-overlay-host'); document.body.append(host);
            let settled = false;
            const finish = (r: ChangeRecord | null) => { if (settled) return; settled = true; off(); host.remove(); roots.delete(host); resolve(r); };
            const off = mount(host, <ChangePreview t={t} label={labelText} changes={changes} needsConfirm={blockCount(changes) > CONFIRM_THRESHOLD}
              onCancel={() => finish(null)}
              onApply={async () => { const rec = await writes.apply(labelText, changes); ctx.toast(t(`已完成：${labelText}`, `Done: ${labelText}`), 'success'); finish(rec); }} />);
            dispose(() => finish(null));
          });
        },
        async undo(recordId) {
          const record = writes.log().find(r => r.id === recordId);
          if (!record) throw new Error(t('找不到这条修改记录。', 'That change is no longer in the log.'));
          const deleted = new Map<string, BlockSnapshot>();
          for (const c of record.changes) if (c.kind === 'delete') deleted.set(c.snapshot.uid, c.snapshot);
          let undone = 0, conflicts = 0;
          for (const c of expandRestores(inverse(record.changes), deleted)) {
            if (c.kind === 'update') {
              const now = api.pull('[:block/string]', [':block/uid', c.uid])?.[':block/string'];
              if (now !== c.before) { conflicts++; continue; }
            }
            if ((c.kind === 'create' || c.kind === 'create-page') && api.pull('[:block/uid]', [':block/uid', c.uid])) { conflicts++; continue; }
            if (c.kind === 'create-page' && api.pull('[:block/uid]', [':node/title', c.title])) { conflicts++; continue; }
            await run(c); undone++;
          }
          await settings.set(logKey, writes.log().filter(r => r.id !== recordId));
          return { undone, conflicts };
        },
      };

      const ctx: Ctx = {
        id: def.id, prefix: def.prefix, api, settings, t, dispose, mount, writes,
        dark: () => darkNow,
        async navigate(uid, sidebar = false) {
          if (sidebar) { await api.ui.rightSidebar.addWindow({ window: { type: api.pull('[:node/title]', [':block/uid', uid])?.[':node/title'] ? 'outline' : 'block', 'block-uid': uid } }); return; }
          try { await api.ui.mainWindow.closeComponent(); } catch { /* no component open */ }
          if (api.pull('[:node/title]', [':block/uid', uid])?.[':node/title']) await api.ui.mainWindow.openPage({ page: { uid } });
          else await api.ui.mainWindow.openBlock({ block: { uid } });
        },
        toast(message, intent = 'none') {
          if (!toaster) { const host = root(`${def.prefix}-toaster`); document.body.append(host); toaster = Toaster.create({ position: Position.BOTTOM_RIGHT, maxToasts: 3 }, host); }
          toaster.show({ message, intent, timeout: 5000 });
        },
        palette(zh, en, fn) { const l = label(zh, en); api.ui.commandPalette.addCommand({ label: l, callback: guard(fn) }); dispose(() => api.ui.commandPalette.removeCommand({ label: l })); },
        slash(zh, en, fn) {
          const l = label(zh, en);
          // A string returned synchronously is inserted at the cursor by Roam.
          api.ui.slashCommand.addCommand({ label: l, callback: (args: any) => {
            try { const out = fn(args?.['block-uid'] ?? api.ui.getFocusedBlock()?.['block-uid'] ?? null); if (typeof out === 'string') return out; void Promise.resolve(out).catch(e => ctx.toast(String(e), 'danger')); }
            catch (e) { ctx.toast(String(e), 'danger'); }
            return '';
          } });
          dispose(() => api.ui.slashCommand.removeCommand({ label: l }));
        },
        blockMenu(zh, en, fn) { const l = label(zh, en); api.ui.blockContextMenu.addCommand({ label: l, callback: (e: any) => void guard(() => fn(e['block-uid']))() }); dispose(() => api.ui.blockContextMenu.removeCommand({ label: l })); },
        pageMenu(zh, en, fn) {
          const l = label(zh, en);
          api.ui.pageContextMenu.addCommand({ label: l, callback: (e: any) => { const uid = e['page-uid']; const title = api.pull('[:node/title]', [':block/uid', uid])?.[':node/title'] ?? ''; void guard(() => fn(uid, title))(); } });
          dispose(() => api.ui.pageContextMenu.removeCommand({ label: l }));
        },
        topbar(icon, zh, en, fn) {
          const bar = document.querySelector('.rm-topbar'); if (!bar) return null;
          const wrap = document.createElement('span'); wrap.className = `${def.prefix}-topbar`;
          const button = document.createElement('button'); button.type = 'button'; button.className = `bp3-button bp3-minimal bp3-small bp3-icon-${icon}`; button.title = t(zh, en); button.setAttribute('aria-label', t(zh, en));
          button.onclick = (e) => { e.stopPropagation(); void guard(() => fn(button))(); };
          wrap.append(button);
          // Insert as a direct child of the top bar, before Roam's "more" menu; nesting inside a
          // popover target would also open Roam's menu on click (seen in Roam).
          const spacer = document.createElement('div'); spacer.className = 'rm-topbar__spacer-sm';
          const more = [...bar.children].find(c => c.querySelector('.bp3-icon-more'));
          if (more) { bar.insertBefore(wrap, more); bar.insertBefore(spacer, more); } else bar.append(spacer, wrap);
          dispose(() => { wrap.remove(); spacer.remove(); });
          return button;
        },
        inline(name, Component, options = {}) {
          const selector = `button.rm-xparser-default-${CSS.escape(name)}`;
          const mounted = new Map<HTMLElement, () => void>();
          const scan = () => {
            for (const button of document.querySelectorAll<HTMLElement>(selector)) {
              if (button.dataset.rs2Mounted) continue;
              const block = button.closest<HTMLElement>('.rm-block__input, .roam-block');
              const blockUid = uidFromBlockId(block?.id);
              if (!blockUid) continue;
              const siblings = [...(block?.querySelectorAll(selector) ?? [])];
              const index = siblings.indexOf(button);
              button.dataset.rs2Mounted = '1';
              const host = root(`${def.prefix}-inline dont-unfocus-block`); host.dataset.blockUid = blockUid;
              if (options.inline) host.style.display = 'inline';
              button.style.display = 'none'; button.after(host);
              const off = mount(host, <InlineHost blockUid={blockUid} index={Math.max(0, index)} />);
              mounted.set(button, () => { off(); host.remove(); roots.delete(host); delete button.dataset.rs2Mounted; button.style.display = ''; });
            }
            for (const [button, off] of mounted) if (!button.isConnected) { off(); mounted.delete(button); }
          };
          // Roam renders a block before its new string is in the database (seen in Roam: a clip
          // inserted while editing mounted with empty arguments), so arguments follow a pull watch.
          function InlineHost({ blockUid, index }: { blockUid: string; index: number }) {
            const read = () => componentArgs(api.pull('[:block/string]', [':block/uid', blockUid])?.[':block/string'] ?? '', name, index);
            const [args, setArgs] = React.useState<string[] | null>(read);
            React.useEffect(() => {
              const pattern = '[:block/string]', eid = `[:block/uid "${blockUid}"]`;
              const update = () => setArgs(read());
              api.data.addPullWatch(pattern, eid, update);
              const retry = window.setTimeout(update, 400);
              return () => { clearTimeout(retry); api.data.removePullWatch(pattern, eid, update); };
            }, [blockUid, index]);
            return args ? <Component blockUid={blockUid} args={args} ctx={ctx} index={index} /> : null;
          }
          const observer = new MutationObserver(() => scan());
          observer.observe(document.body, { childList: true, subtree: true });
          scan();
          dispose(() => { observer.disconnect(); for (const off of mounted.values()) off(); mounted.clear(); });
        },
        mainView(viewId, Component) {
          const full = `${def.prefix}-${viewId}`;
          // Roam renders this with its own React, so it must return an element, not a DOM node.
          const View = (props: any) => {
            const [dark, setDark] = React.useState(darkNow);
            React.useEffect(() => { const timer = window.setInterval(() => setDark(darkNow), 1000); return () => clearInterval(timer); }, []);
            const args = Array.isArray(props?.args) ? props.args : [];
            return <div className={`${def.prefix}-root ${def.prefix}-main${dark ? ` ${Classes.DARK}` : ''}`}><Component ctx={ctx} args={args} /></div>;
          };
          api.ui.mainWindow.registerComponent(full, View);
          dispose(() => { try { api.ui.mainWindow.unregisterComponent(full); } catch { /* older Roam */ } });
          return (...args: unknown[]) => api.ui.mainWindow.openComponent(full, { args });
        },
        dock(dockId, title, Component) {
          let host: HTMLElement | null = null, off: (() => void) | null = null;
          const state = () => settings.get<{ x: number; y: number; w: number; h: number; collapsed: boolean }>(`dock-${dockId}`, { x: -1, y: -1, w: 420, h: 360, collapsed: false });
          const close = () => { off?.(); off = null; host?.remove(); if (host) roots.delete(host); host = null; };
          const open = () => {
            if (host) return;
            host = root(`${def.prefix}-dock`); document.body.append(host);
            off = mount(host, <Dock title={title} initial={state()} t={t} onChange={s => void settings.set(`dock-${dockId}`, s)} onClose={close}><Component ctx={ctx} close={close} /></Dock>);
          };
          dispose(close);
          return { open, close, isOpen: () => !!host };
        },
      };

      if (def.settings && extensionAPI.settings.panel?.create) {
        const Panel = def.settings;
        extensionAPI.settings.panel.create({ tabTitle: def.title[1], settings: [{ id: 'panel', name: t('设置', 'Settings'), action: { type: 'reactComponent', component: () => <Panel ctx={ctx} /> } }] });
      }
      try { await def.setup(ctx); } catch (e) { unload(); throw e; }
    },
    onunload: unload,
  };
}
