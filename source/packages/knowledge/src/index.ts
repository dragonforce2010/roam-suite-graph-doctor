import { definePlugin } from '../../core/src/index.ts';
import type { PluginContext } from '../../core/src/types.ts';
import { openTags } from './tags.ts';
import { openTableEditor } from './table-editor.ts';
import { openPDF } from './pdf-view.ts';
import { loadOutline } from './load.ts';
import { renderMarkmap } from './markmap.ts';
import { node, button, sourceInput, stylePanel, errorText } from './ui.ts';

function openMindmap(ctx: PluginContext): void {
  ctx.openPanel('大纲脑图', 'Outline mindmap', body => {
    stylePanel(body); const source = sourceInput(ctx, body), status = node('p'); status.setAttribute('role', 'status'); const host = node('div');
    let cleanup: (() => void) | undefined, disposed = false, request = 0;
    const load = async () => {
      const id = ++request; status.textContent = ctx.t('读取大纲…', 'Reading outline…');
      try { const outline = await loadOutline(ctx, source.value); if (disposed || id !== request) return; cleanup?.(); host.replaceChildren(); cleanup = renderMarkmap(ctx, host, outline); status.textContent = ctx.t('脑图已加载。', 'Mindmap loaded.'); }
      catch (error) { if (!disposed && id === request) status.textContent = errorText(error); }
    };
    body.append(button(ctx, '加载脑图', 'Load mindmap', () => { void load(); }), status, host);
    return () => { disposed = true; request++; cleanup?.(); };
  });
}

export default definePlugin({ id: 'roam-knowledge', title: ['内容工具', 'Content tools'], setup(ctx) {
  ctx.command('脑图：从页面或块打开', 'Mindmap: open page or block', () => openMindmap(ctx));
  ctx.command('标签：浏览与统计', 'Tags: browse and count', () => openTags(ctx));
  ctx.command('表格：编辑 Markdown 或原生表格', 'Table: edit Markdown or native table', () => openTableEditor(ctx));
  ctx.command('导出：可配置 PDF', 'Export: configurable PDF', () => openPDF(ctx));
} });
