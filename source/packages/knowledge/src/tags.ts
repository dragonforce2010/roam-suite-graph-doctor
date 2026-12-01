import type { PluginContext } from '../../core/src/types.ts';
import { indexTags, type TagUsage } from './references.ts';
import { node, button, errorText, stylePanel } from './ui.ts';

export function openTags(ctx: PluginContext): void {
  ctx.openPanel('标签浏览器', 'Tag browser', body => {
    stylePanel(body);
    body.append(node('p', ctx.t('只统计 #标签 和 #[[多词标签]]，不把普通 [[页面链接]] 当成标签。', 'Counts #tags and #[[multiword tags]]. Ordinary [[page links]] are not tags.')));
    const toolbar = node('div'); toolbar.className = 'rps-toolbar';
    const search = node('input'); search.type = 'search'; search.placeholder = ctx.t('搜索标签', 'Search tags'); search.setAttribute('aria-label', search.placeholder);
    const sort = node('select'); for (const [value, zh, en] of [['count', '按使用量', 'By usage'], ['name', '按名称', 'By name']]) { const option = node('option', ctx.t(zh, en)); option.value = value; sort.append(option); }
    sort.value = ctx.storage.get('tagSort', 'count'); toolbar.append(search, sort);
    const status = node('p'); status.setAttribute('role', 'status');
    const list = node('div'); let tags: TagUsage[] = [], limit = 100, disposed = false, controller = new AbortController();
    const render = () => {
      list.replaceChildren(); let visible = tags.filter(tag => tag.title.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));
      if (sort.value === 'name') visible = [...visible].sort((a, b) => a.title.localeCompare(b.title));
      status.textContent = ctx.t(`${visible.length} 个标签；显示前 ${Math.min(limit, visible.length)} 个。`, `${visible.length} tags; showing ${Math.min(limit, visible.length)}.`);
      if (!visible.length) list.append(node('p', ctx.t('没有匹配的标签。', 'No matching tags.')));
      for (const tag of visible.slice(0, limit)) {
        const details = node('details'), summary = node('summary', `#${tag.title} · ${ctx.t(`${tag.count} 个块 / ${tag.occurrences} 次`, `${tag.count} blocks / ${tag.occurrences} occurrences`)}`); details.append(summary);
        if (tag.pageUid) details.append(button(ctx, '打开标签页', 'Open tag page', () => { void ctx.roam.open(tag.pageUid!).catch(error => { status.textContent = errorText(error); }); }));
        let loaded = false;
        details.ontoggle = () => {
          if (!details.open || loaded) return; loaded = true;
          const sources = node('ol'); let count = 0;
          const more = button(ctx, '显示更多来源', 'More sources', () => append());
          const append = () => {
            for (const block of tag.blocks.slice(count, count + 100)) { const li = node('li'); const open = node('button', `${block.pageTitle ?? ''} · ${block.text.slice(0, 180)}`); open.onclick = () => { void ctx.roam.open(block.uid).catch(error => { status.textContent = errorText(error); }); }; li.append(open); sources.append(li); }
            count += 100; more.hidden = count >= tag.blocks.length;
          }; details.append(sources, more); append();
        }; list.append(details);
      }
      if (visible.length > limit) list.append(button(ctx, '显示更多标签', 'More tags', () => { limit += 100; render(); }));
    };
    const load = async () => {
      controller.abort(); controller = new AbortController(); const signal = controller.signal;
      status.textContent = ctx.t('正在读取标签…', 'Reading tags…');
      try {
        const [blocks, pages] = await Promise.all([ctx.roam.allBlocks(), ctx.roam.allPages()]);
        const result = await indexTags(blocks, pages, signal, done => { if (!disposed) status.textContent = ctx.t(`扫描 ${done}/${blocks.length} 个块`, `Scanning ${done}/${blocks.length} blocks`); });
        if (disposed || signal.aborted) return; tags = result; render();
      } catch (error) { if (!disposed && !signal.aborted) status.textContent = errorText(error); }
    };
    toolbar.append(button(ctx, '刷新', 'Refresh', () => { void load(); }));
    body.append(toolbar, status, list);
    search.oninput = () => { limit = 100; render(); }; sort.onchange = () => { void ctx.storage.set('tagSort', sort.value); render(); };
    void load(); return () => { disposed = true; controller.abort(); };
  });
}
