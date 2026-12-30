// v2 runtime: Roam-native entry points, inline components, a non-modal dock, theme following
// and the safe-write layer (preview → apply → log → undo). Everything registered here is
// disposed on unload in reverse order.
import React from 'react';
import ReactDOM from 'react-dom';
import { Classes, Position, Toaster } from '@blueprintjs/core';
import type { IToaster, Intent } from '@blueprintjs/core';
import { blockCount, componentArgs, CONFIRM_THRESHOLD, isDarkBackground, luminance, pickAccent, sampleSteps, uidFromBlockId } from './model.ts';
import type { BlockSnapshot, Change, ChangeRecord, SampleBlock } from './model.ts';
import { Boundary, ChangePreview, Dock, ShortcutSheet, v2Css } from './ui.tsx';
import type { Shortcut } from './ui.tsx';
import { createWrites, hasBlocks, liveReferences } from './writes.ts';
import type { Applied } from './writes.ts';

type Api = any;
export interface Settings { get<T>(key: string, fallback: T): T; set(key: string, value: unknown): Promise<void> }
export interface InlineProps { blockUid: string; args: string[]; ctx: Ctx; index: number }
export interface Ctx {
  id: string; prefix: string; api: Api; settings: Settings;
  t(zh: string, en: string): string;
  /** Runs `fn` on unload; the returned function takes that back (for things that end earlier). */
  dispose(fn: () => void): () => void;
  /** Aborted on unload. */
  signal: AbortSignal;
  /** `hotkey` is only the default (e.g. `alt-shift-t`): people can change it in Roam's hotkey settings. */
  palette(zh: string, en: string, run: () => unknown, hotkey?: string): void;
  slash(zh: string, en: string, run: (blockUid: string | null) => unknown): void;
  blockMenu(zh: string, en: string, run: (blockUid: string) => unknown): void;
  pageMenu(zh: string, en: string, run: (pageUid: string, title: string) => unknown): void;
  topbar(icon: string, zh: string, en: string, run: (anchor: HTMLElement) => unknown): HTMLElement | null;
  inline(name: string, Component: React.ComponentType<InlineProps>, options?: { inline?: boolean }): void;
  mainView(viewId: string, Component: React.ComponentType<{ ctx: Ctx; args: unknown[] }>): (...args: unknown[]) => void;
  dock(dockId: string, title: () => string, Component: React.ComponentType<{ ctx: Ctx; close: () => void }>, options?: { mini?: React.ComponentType<{ ctx: Ctx }>; size?: { w: number; h: number }; onClose?(): void }): { open(): void; close(): void; isOpen(): boolean };
  /** Small chips under a page title (problems, actions); the component renders null when there is nothing to say. */
  pageChips(Component: React.ComponentType<{ ctx: Ctx; pageUid: string; title: string }>): void;
  /** Creates (once) and opens a sample page made only of fictional content; removable with `removeSamples`. */
  sample(title: string, blocks: readonly SampleBlock[], alsoRemove?: readonly string[]): Promise<string>;
  /** Asks first. `titles` are the sample pages; pages they only linked to go when they are still empty and unused. */
  removeSamples(titles: readonly string[]): Promise<number>;
  /** Registers a shortcut sheet; returns a function that opens it (also bound to the palette). */
  shortcuts(items: readonly Shortcut[]): () => void;
  mount(host: HTMLElement, node: React.ReactNode): () => void;
  /** Opens a page or block; closes a component view first, which otherwise keeps the main window (seen in Roam). */
  navigate(uid: string, sidebar?: boolean): Promise<void>;
  toast(message: string, intent?: Intent, action?: { text: string; icon?: string; onClick(): void }, timeout?: number): void;
  dark(): boolean;
  writes: SafeWrites;
}
export interface SafeWrites {
  /** Shows the preview; resolves with what was applied, or null when cancelled. */
  /** `warning`: what the changes themselves do not show. */
  review(label: string, changes: Change[], warning?: string): Promise<Applied | null>;
  /** Applies the changes that still match the live graph and reports the others in `skipped`. */
  apply(label: string, changes: Change[]): Promise<Applied>;
  undo(recordId: string): Promise<{ undone: number; conflicts: number }>;
  log(): ChangeRecord[];
  snapshot(uid: string): BlockSnapshot | null;
}
/** `changeLog`: the extension shows a change log, so records are kept in its settings; otherwise only until Roam reloads. */
export interface ExtensionDefinition { id: string; prefix: string; title: [string, string]; css?: string; changeLog?: boolean; setup(ctx: Ctx): void | Promise<void>; settings?: React.ComponentType<{ ctx: Ctx }> }

const live = (): Map<string, () => void> => ((globalThis as any).__roamSuiteV2 ??= new Map());

/** Runs `fn` once per frame however often it is called; the timer covers hidden tabs, which have no frames. */
function perFrame(fn: () => void) {
  let frame = 0, timer = 0;
  const cancel = () => { cancelAnimationFrame(frame); clearTimeout(timer); frame = timer = 0; };
  const go = () => { cancel(); fn(); };
  return Object.assign(() => { if (frame) return; frame = requestAnimationFrame(go); timer = window.setTimeout(go, 250); }, { cancel });
}

export function defineExtension(def: ExtensionDefinition) {
  let disposers = new Set<() => void>();
  const unload = () => {
    const list = [...disposers]; disposers = new Set();
    for (const fn of list.reverse()) { try { fn(); } catch { /* keep disposing */ } }
    live().delete(def.id); if (!live().size) delete (globalThis as any).__roamSuiteV2;
  };
  return {
    async onload({ extensionAPI }: { extensionAPI: any }) {
      live().get(def.id)?.(); unload(); live().set(def.id, unload);
      const api: Api = (globalThis as any).roamAlphaAPI;
      const mine = disposers;
      const dispose = (fn: () => void) => { const entry = () => fn(); mine.add(entry); return () => { mine.delete(entry); }; };
      const aborter = new AbortController(); dispose(() => aborter.abort());
      const pending = new Map<string, unknown>();
      const settings: Settings = {
        get<T>(key: string, fallback: T): T { const v = pending.has(key) ? pending.get(key) : extensionAPI.settings.get(key); return (v == null ? fallback : v) as T; },
        async set(key, value) { pending.set(key, value); try { await extensionAPI.settings.set(key, value); } finally { pending.delete(key); } },
      };
      const t = (zh: string, en: string) => (settings.get('language', navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en') === 'zh' ? zh : en);
      const label = (zh: string, en: string) => `${def.title[1].replace(/^Roam Suite: /, '')}: ${t(zh, en)}`;
      const guard = (run: () => unknown) => async () => { try { await run(); } catch (e) { if ((e as Error)?.name === 'AbortError') return; ctx.toast(`${t('操作失败', 'Something went wrong')}: ${e instanceof Error ? e.message : String(e)}`, 'danger'); } };

      const style = document.createElement('style'); style.id = `${def.prefix}-v2`; style.textContent = v2Css + (def.css ?? ''); document.head.append(style); dispose(() => style.remove());
      // Theme: follow Roam's actual background, not the OS setting.
      const roots = new Set<HTMLElement>();
      let darkNow = false;
      const readDark = () => {
        if (document.body.classList.contains('bp3-dark')) return true;
        const chain = [document.querySelector('.roam-body-main'), document.querySelector('.roam-app'), document.querySelector('.roam-main'), document.body, document.documentElement].filter(Boolean) as Element[];
        return isDarkBackground(chain.map(el => getComputedStyle(el).backgroundColor));
      };
      // Tokens that follow the active Roam theme (Roam Studio, Power Themes...): text, surface and accent.
      const themeStyle = document.createElement('style'); themeStyle.id = `${def.prefix}-theme`; document.head.append(themeStyle); dispose(() => themeStyle.remove());
      let themeKey = '';
      const applyTheme = () => {
        darkNow = readDark();
        const source = document.querySelector('.roam-body-main') ?? document.body;
        const fg = getComputedStyle(source).color;
        const surfaces = [document.querySelector('.roam-body-main'), document.querySelector('.roam-app'), document.body].filter(Boolean).map(el => getComputedStyle(el as Element).backgroundColor);
        const surface = surfaces.find(c => luminance(c) !== null && (luminance(c)! < 0.2) === darkNow);
        const link = document.querySelector('.roam-body-main .rm-page-ref--link, .roam-body-main a:not(.bp3-button)');
        const accent = pickAccent([link ? getComputedStyle(link).color : '']);
        const key = `${darkNow}|${fg}|${surface}|${accent}`;
        if (key !== themeKey) {
          themeKey = key;
          themeStyle.textContent = `.${def.prefix}-root.rs2-ui,.${def.prefix}-root .rs2-ui{--rs2-fg:${fg};--rs-fg:${fg}${surface ? `;--rs-surface:${surface}` : ''}${accent ? `;--rs-accent:${accent}` : ''}}`;
        }
        for (const r of roots) r.classList.toggle(Classes.DARK, darkNow);
      };
      const themeObserver = new MutationObserver(() => applyTheme());
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
      const themeTimer = window.setInterval(applyTheme, 2500);
      dispose(() => { themeObserver.disconnect(); clearInterval(themeTimer); });
      applyTheme();
      const root = (cls: string) => { const el = document.createElement('div'); el.className = `${def.prefix}-root rs2-ui ${cls}`; roots.add(el); applyTheme(); return el; };

      const mount = (host: HTMLElement, node: React.ReactNode) => {
        const r = (ReactDOM as any).createRoot ? (ReactDOM as any).createRoot(host) : null;
        const safe = <Boundary t={t} compact={host.style.display === 'inline'}>{node}</Boundary>;
        if (r) r.render(safe); else (ReactDOM as any).render(safe, host);
        let done = false;
        const off = () => { if (done) return; done = true; forget(); try { r ? r.unmount() : (ReactDOM as any).unmountComponentAtNode(host); } catch { /* already gone */ } };
        const forget = dispose(off);
        return off;
      };

      let toaster: IToaster | null = null;
      dispose(() => { toaster?.clear(); document.querySelectorAll(`.${def.prefix}-toaster`).forEach(n => n.remove()); });

      // Safe writes
      const logKey = 'change-log';
      // Pages this suite creates itself (undo, samples) are announced so guards do not react to them.
      const ownPages = (changes: readonly Change[]) => { const titles = changes.flatMap(c => (c.kind === 'create-page' ? [c.title] : [])); if (titles.length) document.dispatchEvent(new CustomEvent('rs2:own-pages', { detail: titles })); };
      let session: ChangeRecord[] = [];
      // Versions before 1.1.1 kept a log here that nobody could open; it held the full text of deleted blocks.
      if (!def.changeLog && settings.get<unknown[]>(logKey, []).length) void settings.set(logKey, []);
      const store = createWrites({
        api, announce: ownPages,
        read: () => (def.changeLog ? settings.get<ChangeRecord[]>(logKey, []) : session),
        save: async log => { if (def.changeLog) await settings.set(logKey, log); else session = log; },
      });
      /** Shows a preview; resolves with the result of `onApply`, or null when cancelled. */
      const preview = <R,>(labelText: string, changes: Change[], note: string, onApply: () => Promise<R>, confirmLabel?: string, warning?: string) => new Promise<R | null>(resolve => {
        const host = root('rs2-overlay-host'); document.body.append(host);
        let settled = false;
        const finish = (r: R | null) => { if (settled) return; settled = true; forget(); off(); host.remove(); roots.delete(host); resolve(r); };
        const forget = dispose(() => finish(null));
        const off = mount(host, <ChangePreview t={t} label={labelText} changes={changes} note={note} warning={warning} confirmLabel={confirmLabel} needsConfirm={blockCount(changes) > CONFIRM_THRESHOLD}
          onCancel={() => finish(null)} onApply={async () => finish(await onApply())} />);
      });
      const undoToast = (record: ChangeRecord) => ({ text: t('撤销', 'Undo'), icon: 'undo', onClick: guard(async () => {
        const { conflicts } = await writes.undo(record.id);
        ctx.toast(conflicts ? t(`${conflicts} 个块之后又被编辑过，未改动。`, `${conflicts} blocks were edited since and were left as they are.`) : t('已撤销。', 'Undone.'), conflicts ? 'warning' : 'success');
      }) });
      const writes: SafeWrites = {
        ...store,
        async undo(recordId) {
          if (!store.log().some(r => r.id === recordId)) throw new Error(t('找不到这条修改记录。', 'That change is no longer in the log.'));
          return store.undo(recordId);
        },
        review(labelText, changes, warning) {
          if (!changes.length) { ctx.toast(t('没有需要修改的内容。', 'Nothing to change.')); return Promise.resolve(null); }
          const note = def.changeLog ? t('先预览再应用；应用后可在“修改记录”里一键撤销。', 'Review, then apply. Every change can be undone from the change log.')
            : t('先预览再应用；应用后可在提示里撤销，也可按 ⌘Z / Ctrl+Z。', 'Review, then apply. Undo it from the message that follows, or with ⌘Z / Ctrl+Z.');
          return preview(labelText, changes, note, async () => {
            const rec = await writes.apply(labelText, changes);
            const action = def.changeLog || !rec.changes.length ? undefined : undoToast(rec);
            if (rec.skipped.length) ctx.toast(t(`${rec.skipped.length} 项在预览后有变化，已跳过；完成 ${rec.changes.length} 项。`, `${rec.skipped.length} changed in the meantime and were left alone; ${rec.changes.length} applied.`), 'warning', action);
            else ctx.toast(t(`已完成：${labelText}`, `Done: ${labelText}`), 'success', action);
            return rec;
          }, undefined, warning);
        },
      };

      const ctx: Ctx = {
        id: def.id, prefix: def.prefix, api, settings, t, dispose, signal: aborter.signal, mount, writes,
        dark: () => darkNow,
        async navigate(uid, sidebar = false) {
          if (sidebar) { await api.ui.rightSidebar.addWindow({ window: { type: api.pull('[:node/title]', [':block/uid', uid])?.[':node/title'] ? 'outline' : 'block', 'block-uid': uid } }); return; }
          try { await api.ui.mainWindow.closeComponent(); } catch { /* no component open */ }
          if (api.pull('[:node/title]', [':block/uid', uid])?.[':node/title']) await api.ui.mainWindow.openPage({ page: { uid } });
          else await api.ui.mainWindow.openBlock({ block: { uid } });
        },
        toast(message, intent = 'none', action, timeout) {
          if (!toaster) { const host = root(`${def.prefix}-toaster`); document.body.append(host); toaster = Toaster.create({ position: Position.BOTTOM_RIGHT, maxToasts: 3 }, host); }
          toaster.show({ message, intent, timeout: timeout ?? (action ? 12000 : 5000), action: action ? { text: action.text, icon: action.icon as any, onClick: action.onClick } : undefined });
        },
        palette(zh, en, fn, hotkey) {
          const l = label(zh, en), commands = extensionAPI.ui?.commandPalette ?? api.ui.commandPalette;
          commands.addCommand({ label: l, callback: guard(fn), ...(hotkey ? { 'default-hotkey': hotkey } : {}) });
          dispose(() => commands.removeCommand({ label: l }));
        },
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
          // Inside a ((reference)) the component belongs to the referenced block, not to the block around it.
          const ownerOf = (el: Element) => el.closest<HTMLElement>('.rm-block-ref[data-uid], .rm-block__input, .roam-block');
          const attach = (button: HTMLElement) => {
            if (button.dataset.rs2Mounted || !button.isConnected) return;
            const owner = ownerOf(button);
            const blockUid = owner?.dataset.uid ?? uidFromBlockId(owner?.id);
            if (!owner || !blockUid) return;
            const index = [...owner.querySelectorAll(selector)].filter(b => ownerOf(b) === owner).indexOf(button);
            button.dataset.rs2Mounted = '1';
            const host = root(`${def.prefix}-inline dont-unfocus-block`); host.dataset.blockUid = blockUid;
            if (options.inline) host.style.display = 'inline';
            button.style.display = 'none'; button.after(host);
            // When the component cannot be read, Roam's own button stays visible instead of nothing.
            const off = mount(host, <InlineHost blockUid={blockUid} index={Math.max(0, index)} onFound={found => { button.style.display = found ? 'none' : ''; }} />);
            mounted.set(button, () => { off(); host.remove(); roots.delete(host); delete button.dataset.rs2Mounted; button.style.display = ''; });
          };
          // Roam renders a block before its new string is in the database (seen in Roam: a clip
          // inserted while editing mounted with empty arguments), so arguments follow a pull watch.
          function InlineHost({ blockUid, index, onFound }: { blockUid: string; index: number; onFound(found: boolean): void }) {
            const read = () => componentArgs(api.pull('[:block/string]', [':block/uid', blockUid])?.[':block/string'] ?? '', name, index);
            const [args, setArgs] = React.useState<string[] | null>(read);
            React.useEffect(() => {
              const pattern = '[:block/string]', eid = `[:block/uid "${blockUid}"]`;
              const update = () => setArgs(read());
              api.data.addPullWatch(pattern, eid, update);
              const retry = window.setTimeout(update, 400);
              return () => { clearTimeout(retry); api.data.removePullWatch(pattern, eid, update); };
            }, [blockUid, index]);
            React.useEffect(() => { if (args) { onFound(true); return; } const timer = window.setTimeout(() => onFound(false), 600); return () => clearTimeout(timer); }, [!args]);
            return args ? <Component blockUid={blockUid} args={args} ctx={ctx} index={index} /> : null;
          }
          // Only added nodes are searched, once per frame; Roam changes the page in many small steps.
          let added: Element[] = [];
          const scan = perFrame(() => {
            const list = added; added = [];
            for (const el of list) if (el.isConnected) { if (el.matches(selector)) attach(el as HTMLElement); el.querySelectorAll<HTMLElement>(selector).forEach(attach); }
            for (const [button, off] of mounted) if (!button.isConnected) { off(); mounted.delete(button); }
          });
          const observer = new MutationObserver(records => {
            for (const r of records) r.addedNodes.forEach(n => { if (n instanceof Element) added.push(n); });
            scan();
          });
          observer.observe(document.body, { childList: true, subtree: true });
          document.querySelectorAll<HTMLElement>(selector).forEach(attach);
          dispose(() => { observer.disconnect(); scan.cancel(); for (const off of mounted.values()) off(); mounted.clear(); });
        },
        mainView(viewId, Component) {
          const full = `${def.prefix}-${viewId}`;
          // Roam renders this with its own React, so it must return an element, not a DOM node.
          const View = (props: any) => {
            const [dark, setDark] = React.useState(darkNow);
            React.useEffect(() => { const timer = window.setInterval(() => setDark(darkNow), 1000); return () => clearInterval(timer); }, []);
            const args = Array.isArray(props?.args) ? props.args : [];
            return <div className={`${def.prefix}-root rs2-ui ${def.prefix}-main${dark ? ` ${Classes.DARK}` : ''}`}><Boundary t={t}><Component ctx={ctx} args={args} /></Boundary></div>;
          };
          api.ui.mainWindow.registerComponent(full, View);
          dispose(() => { try { api.ui.mainWindow.unregisterComponent(full); } catch { /* older Roam */ } });
          return (...args: unknown[]) => api.ui.mainWindow.openComponent(full, { args });
        },
        dock(dockId, title, Component, options = {}) {
          let host: HTMLElement | null = null, off: (() => void) | null = null;
          const state = () => settings.get<{ x: number; y: number; w: number; h: number; collapsed: boolean }>(`dock-${dockId}`, { x: -1, y: -1, w: options.size?.w ?? 420, h: Math.min(options.size?.h ?? 360, window.innerHeight - 120), collapsed: false });
          const close = () => { if (!host) return; options.onClose?.(); off?.(); off = null; host?.remove(); if (host) roots.delete(host); host = null; };
          const open = () => {
            if (host) return;
            host = root(`${def.prefix}-dock`); document.body.append(host);
            const Mini = options.mini;
            off = mount(host, <Dock title={title} initial={state()} t={t} mini={Mini ? <Mini ctx={ctx} /> : undefined} onChange={s => void settings.set(`dock-${dockId}`, s)} onClose={close}><Component ctx={ctx} close={close} /></Dock>);
          };
          dispose(close);
          return { open, close, isOpen: () => !!host };
        },
        pageChips(Component) {
          const mounted = new Map<HTMLElement, () => void>();
          const scan = () => {
            for (const h1 of document.querySelectorAll<HTMLElement>('.roam-article .rm-title-display')) {
              const title = h1.textContent?.trim() ?? '';
              const prev = h1.dataset[`rs2${def.prefix}`];
              if (prev === title) continue;
              mounted.get(h1)?.(); mounted.delete(h1);
              const pageUid = api.pull('[:block/uid]', [':node/title', title])?.[':block/uid'];
              h1.dataset[`rs2${def.prefix}`] = title;
              if (!pageUid) continue;
              const host = root(`rs2-page-chips ${def.prefix}-chips`);
              const anchor = h1.closest('.rm-title-display-container') ?? h1;
              anchor.after(host);
              const off = mount(host, <Component ctx={ctx} pageUid={pageUid} title={title} />);
              mounted.set(h1, () => { off(); host.remove(); roots.delete(host); delete h1.dataset[`rs2${def.prefix}`]; });
            }
            for (const [h1, off] of mounted) if (!h1.isConnected) { off(); mounted.delete(h1); }
          };
          const later = perFrame(scan);
          const observer = new MutationObserver(() => later());
          observer.observe(document.body, { childList: true, subtree: true, characterData: true });
          scan();
          dispose(() => { observer.disconnect(); later.cancel(); for (const off of mounted.values()) off(); mounted.clear(); });
        },
        async sample(title, blocks, alsoRemove = []) {
          const existing = api.pull('[:block/uid]', [':node/title', title])?.[':block/uid'];
          if (existing) { await ctx.navigate(existing); return existing; }
          document.dispatchEvent(new CustomEvent('rs2:own-pages', { detail: [title, ...alsoRemove] }));
          const pageUid = api.util.generateUID();
          // Only pages that this sample brings into being may be removed again.
          const fresh = alsoRemove.filter(t => !api.pull('[:block/uid]', [':node/title', t]));
          await api.data.page.create({ page: { title, uid: pageUid } });
          for (const step of sampleSteps(pageUid, blocks, () => api.util.generateUID())) await api.data.block.create({ location: { 'parent-uid': step.parent, order: step.order }, block: { uid: step.uid, string: step.string } });
          const extra = fresh.map(t => api.pull('[:block/uid]', [':node/title', t])?.[':block/uid']).filter(Boolean) as string[];
          await settings.set('samples', [...new Set([...settings.get<string[]>('samples', []), pageUid, ...extra])]);
          await ctx.navigate(pageUid);
          return pageUid;
        },
        async removeSamples(titles) {
          const titleOf = (uid: string): string | undefined => api.pull('[:node/title]', [':block/uid', uid])?.[':node/title'];
          const pages = settings.get<string[]>('samples', []).flatMap(uid => { const title = titleOf(uid); return title ? [{ uid, title }] : []; });
          const samples = pages.filter(p => titles.includes(p.title)), linked = pages.filter(p => !titles.includes(p.title));
          const pageOf = (uid: string) => api.pull('[{:block/page [:block/uid]}]', [':block/uid', uid])?.[':block/page']?.[':block/uid'];
          // A page the sample only linked to is the user's as soon as it has content or another reference.
          const unused = (uid: string) => !hasBlocks(api, uid) && liveReferences(api, uid).every(b => samples.some(p => p.uid === pageOf(b)));
          const list = [...samples, ...linked.filter(p => unused(p.uid))];
          if (!list.length) return 0;
          const removed = await preview(t('移除示例页', 'Remove sample pages'), list.map(p => ({ kind: 'delete-page' as const, uid: p.uid, title: p.title })), t('这些示例页和页上的所有内容都会被删除。', 'These sample pages and everything on them will be deleted.'), async () => {
            let n = 0;
            for (const p of list) if (titleOf(p.uid) && (titles.includes(p.title) || unused(p.uid))) { await api.data.page.delete({ page: { uid: p.uid } }); n++; }
            await settings.set('samples', []);
            return n;
          }, t(`删除 ${list.length} 页`, `Delete ${list.length}`));
          return removed ?? 0;
        },
        shortcuts(items) {
          const open = () => {
            const host = root('rs2-overlay-host'); document.body.append(host);
            const close = () => { forget(); off(); host.remove(); roots.delete(host); };
            const forget = dispose(close);
            const off = mount(host, <ShortcutSheet t={t} title={t(`${def.title[0].replace(/^Roam Suite：/, '')} · 快捷键`, `${def.title[1].replace(/^Roam Suite: /, '')} · Keyboard shortcuts`)} items={items} onClose={close} />);
          };
          ctx.palette('快捷键一览', 'Keyboard shortcuts', open);
          return open;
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
