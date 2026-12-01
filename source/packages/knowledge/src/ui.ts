import type { PluginContext } from '../../core/src/types.ts';
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] { const element = document.createElement(tag); element.textContent = text; return element; }
export function button(ctx: PluginContext, zh: string, en: string, action: () => void): HTMLButtonElement { const element = node('button', ctx.t(zh, en)); element.type = 'button'; element.onclick = action; return element; }
export function downloadBlob(blob: Blob, name: string): void { const url = URL.createObjectURL(blob), link = node('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export function currentSource(): string {
  const match = location.hash.match(/\/(?:page|block)\/([^/?]+)/); return match ? decodeURIComponent(match[1]) : '';
}
export function sourceInput(ctx: PluginContext, body: HTMLElement): HTMLInputElement {
  const label = node('label', ctx.t('页面标题或块 UID', 'Page title or block UID')); const input = node('input'); input.type = 'text'; input.value = currentSource(); input.style.width = '100%'; label.append(input); body.append(label); return input;
}
const zhErrors: Record<string, string> = {
  'Delimiter must be one character': '分隔符必须是单个字符。',
  'Unclosed quoted clipboard cell': '剪贴板单元格的引号未闭合。',
  'Invalid cell location': '单元格位置无效。',
  'Select a native {{[[table]]}} root block': '请选择原生 {{[[table]]}} 表格的根块。',
  'Cyclic native table': '原生表格存在循环结构。',
  'Native table contains branching rows. Export the source first; this editor only edits single-path rows.': '原生表格包含分叉行。请先导出原内容；本编辑器只编辑单路径行。',
  'Invalid page dimensions': '页面尺寸无效。',
  'Page margins leave insufficient printable area': '页边距过大，可打印区域不足。',
};
/** Model-layer errors are English; show the Chinese text when Roam's UI is Chinese. */
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const zh = typeof navigator !== 'undefined' && navigator.language.startsWith('zh');
  return zh && zhErrors[message] ? zhErrors[message] : message;
}
export const contentCSS = `
.rps-content input:not([type=checkbox]),.rps-content textarea,.rps-content select{border:1px solid #8886;border-radius:4px;padding:6px;background:Canvas;color:CanvasText;max-width:100%;box-sizing:border-box}
.rps-content button{margin:4px;padding:5px 9px;cursor:pointer}.rps-content button:disabled{cursor:default;opacity:.55}.rps-content :focus-visible{outline:2px solid #427bd2;outline-offset:2px}
.rps-content table{border-collapse:collapse;width:100%}.rps-content td,.rps-content th{border:1px solid #8886;padding:4px}.rps-content td textarea{width:100%;min-width:100px;resize:vertical}
.rps-content .rps-toolbar{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.rps-content .rps-status{min-height:1.4em;white-space:pre-wrap}
`;
export function stylePanel(body: HTMLElement): void { body.classList.add('rps-content'); const style = node('style'); style.textContent = contentCSS; body.append(style); }
