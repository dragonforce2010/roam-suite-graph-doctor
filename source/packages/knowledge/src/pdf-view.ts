import katexCSS from 'katex/dist/katex.min.css';
import type { PluginContext } from '../../core/src/types.ts';
import { loadOutline } from './load.ts';
import { renderOutline } from './render.ts';
import { exportPDF, defaultPDFOptions, type PDFOptions } from './pdf.ts';
import { node, button, sourceInput, stylePanel, downloadBlob, errorText } from './ui.ts';

export function openPDF(ctx: PluginContext): void {
  ctx.openPanel('PDF 导出', 'PDF export', body => {
    stylePanel(body);
    const style = node('style'); style.textContent = `${katexCSS}\n.rps-pdf{font-family:"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;background:#fff;color:#1f2328;line-height:1.6;padding:0;text-align:left;overflow-wrap:anywhere}.rps-pdf ul{padding-left:1.5em}.rps-pdf li{margin:.35em 0}.rps-pdf h1{font-size:1.8em;margin:.3em 0 .8em}.rps-pdf img{max-width:100%;height:auto;display:block}.rps-pdf pre{font-family:ui-monospace,monospace;white-space:pre-wrap;background:#f5f5f5;padding:8px;border:1px solid #ddd;font-size:.9em}.rps-pdf table{width:100%;border-collapse:collapse;margin:.5em 0}.rps-pdf td,.rps-pdf th{border:1px solid #bbb;padding:6px;vertical-align:top}.rps-pdf a{color:#185abc;text-decoration:underline}.rps-pdf code{white-space:pre-wrap}.rps-pdf .katex-display{overflow-x:auto}.rps-pdf ul:empty{display:none}`; body.append(style);
    const source = sourceInput(ctx, body); const settings = ctx.storage.get<PDFOptions>('pdfOptions', defaultPDFOptions);
    const toolbar = node('div'); toolbar.className = 'rps-toolbar';
    const paper = node('select'); paper.setAttribute('aria-label', ctx.t('纸张', 'Paper'));
    for (const value of ['a4', 'letter']) { const option = node('option', value.toUpperCase()); option.value = value; paper.append(option); } paper.value = settings.paper;
    const landscapeLabel = node('label'), landscape = node('input'); landscape.type = 'checkbox'; landscape.checked = settings.landscape; landscapeLabel.append(landscape, document.createTextNode(ctx.t('横向', 'Landscape')));
    const bulletsLabel = node('label'), bullets = node('input'); bullets.type = 'checkbox'; bullets.checked = true; bulletsLabel.append(bullets, document.createTextNode(ctx.t('保留项目符号', 'Keep bullets')));
    const margin = node('input'); margin.type = 'number'; margin.min = '5'; margin.max = '50'; margin.value = String(settings.margin); margin.style.width = '70px'; margin.setAttribute('aria-label', ctx.t('页边距（毫米）', 'Margin in millimeters'));
    const fontSize = node('input'); fontSize.type = 'number'; fontSize.min = '10'; fontSize.max = '26'; fontSize.value = String(ctx.storage.get('pdfFontSize', 15)); fontSize.style.width = '65px'; fontSize.setAttribute('aria-label', ctx.t('字号（像素）', 'Font size in pixels'));
    const numbersLabel = node('label'), numbers = node('input'); numbers.type = 'checkbox'; numbers.checked = settings.pageNumbers; numbersLabel.append(numbers, document.createTextNode(ctx.t('页码', 'Page numbers')));
    toolbar.append(paper, landscapeLabel, bulletsLabel, node('span', ctx.t('页边距 mm', 'Margin mm')), margin, node('span', ctx.t('字号 px', 'Font px')), fontSize, numbersLabel); body.append(toolbar);
    const fontLabel = node('label', ctx.t('可选：加载本地中文字体文件', 'Optional: load a local CJK font file')), fontFile = node('input'); fontFile.type = 'file'; fontFile.accept = '.ttf,.otf,.woff,.woff2'; fontLabel.append(fontFile); body.append(fontLabel);
    body.append(node('p', ctx.t('PDF 使用浏览器字体渲染以保留中文和公式，正文为图像，链接仍可点击。图片加载或跨域失败会阻止导出，不会静默省略。', 'PDF uses browser font rendering for CJK and formulas. Body text is rasterized; links remain clickable. Failed or CORS-blocked images stop export instead of being silently omitted.')));
    const status = node('p'); status.className = 'rps-status'; status.setAttribute('role', 'status'); body.append(status);
    const scroller = node('div'); scroller.style.cssText = 'max-height:55vh;overflow:auto;border:1px solid #bbb;padding:12px;background:#ddd'; const article = node('article'); article.className = 'rps-pdf'; scroller.append(article);
    let ready = false, busy = false, disposed = false, controller = new AbortController(), font: FontFace | undefined;
    const setLayout = () => { const width = (landscape.checked ? paper.value === 'a4' ? 297 : 279.4 : paper.value === 'a4' ? 210 : 215.9) - Number(margin.value) * 2; article.style.width = `${Math.max(120, width) * 96 / 25.4}px`; article.style.fontSize = `${Math.min(26, Math.max(10, Number(fontSize.value)))}px`; };
    const preview = button(ctx, '加载预览', 'Load preview', () => { void load(); });
    const download = button(ctx, '生成 PDF', 'Generate PDF', () => { void run(); }); download.disabled = true;
    const cancel = button(ctx, '取消', 'Cancel', () => controller.abort()); cancel.disabled = true;
    body.append(preview, download, cancel, scroller);
    const load = async () => {
      if (busy) return; busy = true; ready = false; download.disabled = true; status.textContent = ctx.t('读取内容…', 'Reading content…');
      try {
        const outline = await loadOutline(ctx, source.value); if (disposed) return;
        article.replaceChildren(); renderOutline(article, outline, bullets.checked); setLayout();
        ready = true; download.disabled = false; status.textContent = ctx.t('预览已准备好；生成后请打开 PDF 检查。', 'Preview ready. Open the generated PDF to inspect it.');
      } catch (error) { if (!disposed) status.textContent = errorText(error); } finally { busy = false; }
    };
    const run = async () => {
      if (!ready || busy) return; busy = true; controller = new AbortController(); download.disabled = true; preview.disabled = true; cancel.disabled = false;
      try {
        const options: PDFOptions = { paper: paper.value as PDFOptions['paper'], landscape: landscape.checked, margin: Number(margin.value), filename: `${(article.querySelector('h1')?.textContent ?? 'roam').replace(/[/\\:*?"<>|]/g, '_')}.pdf`, pageNumbers: numbers.checked };
        if (!Number.isFinite(options.margin) || options.margin < 5 || options.margin > 50) throw new Error(ctx.t('页边距必须为 5–50 毫米。', 'Margin must be 5–50 millimeters.'));
        await ctx.storage.set('pdfOptions', options); await ctx.storage.set('pdfFontSize', Number(fontSize.value)); setLayout();
        const blob = await exportPDF(article, options, controller.signal, (current, total) => { if (!disposed) status.textContent = ctx.t(`正在生成第 ${current}/${total} 页…`, `Rendering page ${current}/${total}…`); });
        if (!disposed) { downloadBlob(blob, options.filename); status.textContent = ctx.t('PDF 已下载。请打开检查字体、分页、图片、代码、表格和链接。', 'PDF downloaded. Open it to verify fonts, pagination, images, code, tables, and links.'); }
      } catch (error) { if (!disposed) status.textContent = controller.signal.aborted ? ctx.t('已取消。', 'Cancelled.') : errorText(error); }
      finally { busy = false; if (!disposed) { download.disabled = !ready; preview.disabled = false; cancel.disabled = true; } }
    };
    fontFile.onchange = async () => {
      const file = fontFile.files?.[0]; if (!file) return;
      try { const loaded = new FontFace(`RoamExport-${Date.now()}`, await file.arrayBuffer()); await loaded.load(); if (disposed) return; if (font) document.fonts.delete(font); font = loaded; document.fonts.add(font); article.style.fontFamily = `"${font.family}"`; status.textContent = ctx.t('本地字体已加载，仅用于本次导出。', 'Local font loaded for this export only.'); } catch (error) { status.textContent = errorText(error); }
    };
    paper.onchange = setLayout; landscape.onchange = setLayout; margin.oninput = setLayout; fontSize.oninput = setLayout;
    bullets.onchange = () => { ready = false; download.disabled = true; status.textContent = ctx.t('排版已变更，请重新加载预览。', 'Layout changed. Reload preview.'); };
    source.oninput = () => { ready = false; download.disabled = true; };
    return () => { disposed = true; controller.abort(); if (font) document.fonts.delete(font); };
  });
}
