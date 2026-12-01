import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { chooseInkPageEnd, contentBottom } from './pagination.ts';

export interface PDFOptions { paper: 'a4' | 'letter'; landscape: boolean; margin: number; filename: string; pageNumbers: boolean }
export const defaultPDFOptions: PDFOptions = { paper: 'a4', landscape: false, margin: 15, filename: 'roam-export.pdf', pageNumbers: true };

export async function exportPDF(article: HTMLElement, options: PDFOptions, signal: AbortSignal, progress: (current: number, total: number) => void): Promise<Blob> {
  const check = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  check(); await document.fonts.ready;
  const images = [...article.querySelectorAll('img')];
  await Promise.all(images.map(image => new Promise<void>((resolve, reject) => {
    if (image.complete) return image.naturalWidth > 0 ? resolve() : reject(new Error(`Image unavailable or CORS denied: ${image.alt || image.src.slice(0, 120)}`));
    const timer = setTimeout(() => reject(new Error(`Image timed out: ${image.alt}`)), 15000);
    image.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
    image.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`Image unavailable or CORS denied: ${image.alt || image.src.slice(0, 120)}`)); }, { once: true });
  })));
  check();
  const doc = new jsPDF({ unit: 'mm', format: options.paper, orientation: options.landscape ? 'landscape' : 'portrait', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth(), pageHeight = doc.internal.pageSize.getHeight();
  const widthMM = pageWidth - options.margin * 2, heightMM = pageHeight - options.margin * 2 - (options.pageNumbers ? 5 : 0);
  if (widthMM < 40 || heightMM < 40) throw new Error('Page margins leave insufficient printable area');
  const widthPX = Math.round(widthMM * 96 / 25.4), capacity = heightMM * 96 / 25.4;
  article.style.width = `${widthPX}px`; article.style.boxSizing = 'border-box';
  await new Promise(resolve => requestAnimationFrame(resolve)); check();
  const bounds = article.getBoundingClientRect();
  // Reserve room below the DOM height: html2canvas draws glyphs lower than their line boxes.
  const total = Math.ceil(article.scrollHeight) + 48;
  const protectedIntervals: [number, number][] = [];
  article.querySelectorAll('img,tr,h1,h2,h3,pre,.katex-display').forEach(element => { const r = element.getBoundingClientRect(); protectedIntervals.push([r.top - bounds.top, r.bottom - bounds.top]); });
  const links = [...article.querySelectorAll<HTMLAnchorElement>('a[href]')].flatMap(anchor => [...anchor.getClientRects()].map(rect => ({ href: anchor.href, x: rect.left - bounds.left, y: rect.top - bounds.top, width: rect.width, height: rect.height })));
  const SCALE = 2, CHUNK = 4000;
  // Render the article once, in chunks that stay well under browser canvas limits.
  const chunks: { top: number; canvas: HTMLCanvasElement; blank: Uint8Array }[] = [];
  const chunkCount = Math.ceil(total / CHUNK);
  for (let top = 0, index = 0; top < total; top += CHUNK, index++) {
    check(); progress(index + 1, chunkCount);
    const height = Math.min(CHUNK, total - top);
    const viewport = document.createElement('div'); viewport.style.cssText = `position:fixed;left:-20000px;top:0;width:${widthPX}px;height:${height}px;overflow:hidden;background:white;color:#111;`;
    const copy = article.cloneNode(true) as HTMLElement; copy.style.transform = `translateY(-${top}px)`; copy.style.margin = '0'; viewport.append(copy); document.body.append(viewport);
    try {
      const canvas = await html2canvas(viewport, { backgroundColor: '#ffffff', scale: SCALE, useCORS: true, allowTaint: false, logging: false, width: widthPX, height, windowWidth: Math.max(1200, widthPX), imageTimeout: 15000 });
      check();
      const pixels = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
      const blank = new Uint8Array(height);
      for (let row = 0; row < height; row++) {
        let empty = true;
        for (let y = row * SCALE; empty && y < Math.min(canvas.height, (row + 1) * SCALE); y++) {
          for (let i = y * canvas.width * 4, stop = i + canvas.width * 4; i < stop; i += 4) if (pixels[i] < 235 || pixels[i + 1] < 235 || pixels[i + 2] < 235) { empty = false; break; }
        }
        blank[row] = empty ? 1 : 0;
      }
      chunks.push({ top, canvas, blank });
    } finally { viewport.remove(); }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  const isBlank = (row: number) => { const chunk = chunks[Math.floor(row / CHUNK)]; return !chunk || chunk.blank[row - chunk.top] === 1; };
  const contentEnd = contentBottom(total, isBlank);
  const pages: [number, number][] = [];
  for (let start = 0; start < contentEnd;) { const end = chooseInkPageEnd(start, capacity, contentEnd, isBlank, protectedIntervals); pages.push([start, end]); start = end; }
  const widthDevice = chunks[0]?.canvas.width ?? widthPX * SCALE;
  for (let page = 0; page < pages.length; page++) {
    check(); progress(page + 1, pages.length); const [start, end] = pages[page];
    const slice = document.createElement('canvas'); slice.width = widthDevice; slice.height = Math.max(1, Math.round((end - start) * SCALE));
    const context = slice.getContext('2d')!; context.fillStyle = '#ffffff'; context.fillRect(0, 0, slice.width, slice.height);
    for (const chunk of chunks) {
      const from = Math.max(start, chunk.top), to = Math.min(end, chunk.top + chunk.blank.length);
      if (to <= from) continue;
      context.drawImage(chunk.canvas, 0, Math.round((from - chunk.top) * SCALE), widthDevice, Math.round((to - from) * SCALE), 0, Math.round((from - start) * SCALE), widthDevice, Math.round((to - from) * SCALE));
    }
    if (page) doc.addPage();
    doc.addImage(slice.toDataURL('image/png'), 'PNG', options.margin, options.margin, widthMM, slice.height / slice.width * widthMM, undefined, 'FAST');
    const scale = widthMM / widthPX;
    for (const link of links) if (link.y < end && link.y + link.height > start) {
      const y = Math.max(link.y, start), bottom = Math.min(link.y + link.height, end);
      if (link.x >= 0 && link.x < widthPX) doc.link(options.margin + link.x * scale, options.margin + (y - start) * scale, Math.min(link.width, widthPX - link.x) * scale, (bottom - y) * scale, { url: link.href });
    }
    if (options.pageNumbers) { doc.setFontSize(9); doc.setTextColor(100); doc.text(`${page + 1} / ${pages.length}`, pageWidth / 2, pageHeight - options.margin + 3, { align: 'center' }); }
    slice.width = 0; slice.height = 0;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  for (const chunk of chunks) { chunk.canvas.width = 0; chunk.canvas.height = 0; }
  check(); doc.setProperties({ title: options.filename.replace(/\.pdf$/i, ''), creator: 'Roam Plugin Suite' });
  return doc.output('blob');
}
