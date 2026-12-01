import { Transformer } from 'markmap-lib';
import { Markmap } from 'markmap-view';
import katex from 'katex';
import katexCSS from 'katex/dist/katex.min.css';
import type { PluginContext } from '../../core/src/types.ts';
import { extractReferences, plainReferenceText, taskMarker } from './references.ts';
import type { Outline, OutlineNode } from './tree.ts';
import { flattenOutline } from './tree.ts';
import { sourceURL } from './render.ts';
import { node, button, downloadBlob, errorText } from './ui.ts';

interface MapNode { content: string; children: MapNode[]; payload?: { fold?: number } }

export function renderMarkmap(ctx: PluginContext, host: HTMLElement, outline: Outline): () => void {
  const transformer = new Transformer([]); transformer.md.set({ html: false, linkify: false });
  const style = node('style'); style.textContent = `${katexCSS}\n.rps-map{width:100%;height:60vh;min-height:380px;background:#fff;color:#222}.rps-map a{color:#245eae}.rps-map pre{white-space:pre-wrap}.rps-map .markmap-foreign p{margin:0}.rps-map .katex-display{margin:.3em 0}`; host.append(style);
  const toolbar = node('div'); toolbar.className = 'rps-toolbar'; host.append(toolbar);
  const selector = node('select'); selector.setAttribute('aria-label', ctx.t('子树聚焦', 'Focus subtree'));
  const all = node('option', ctx.t('完整大纲', 'Complete outline')); all.value = ''; selector.append(all);
  for (const block of flattenOutline(outline.children)) { const option = node('option', block.text.slice(0, 70) || block.uid); option.value = block.uid; selector.append(option); }
  toolbar.append(selector);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.classList.add('rps-map'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', ctx.t('大纲脑图，可使用滚轮缩放与拖动平移', 'Outline mindmap; scroll to zoom and drag to pan')); host.append(svg);
  const status = node('p'); status.setAttribute('role', 'status'); host.append(status);
  let disposed = false;
  const html = (source: string): string => {
    const task = taskMarker(source);
    const text = task ? source.slice(task.length) : source;
    let replaced = task ? (task.done ? '☑ ' : '☐ ') : '', cursor = 0;
    for (const ref of extractReferences(text)) {
      replaced += text.slice(cursor, ref.start);
      const uid = ref.kind === 'block' ? ref.value : outline.pageUids.get(ref.value);
      const label = ref.kind === 'block' ? plainReferenceText(outline.blocks.get(ref.value)?.text ?? `((${ref.value}))`, outline.blocks) : `${ref.kind === 'tag' ? '#' : ''}${ref.value}`;
      replaced += label;
      if (uid) replaced += ` [↗](${sourceURL(uid)})`;
      cursor = ref.end;
    }
    replaced += text.slice(cursor);
    const maths: string[] = [];
    // Preserve fenced/inline code; only ordinary text segments are math-enabled.
    const segments = replaced.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/g);
    replaced = segments.map((segment, i) => i % 2 ? segment : segment.replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$/g, (raw, display, inline) => {
      try { const result = katex.renderToString(display ?? inline, { throwOnError: true, trust: false, displayMode: !!display }); const token = `RPSMATHTOKEN${maths.length}END`; maths.push(result); return token; } catch { return raw; }
    })).join('');
    return transformer.md.render(replaced).replace(/RPSMATHTOKEN(\d+)END/g, (_:string, index:string) => maths[Number(index)]);
  };
  const convert = (block: OutlineNode): MapNode => ({ content: `${html(block.text)}<a href="${sourceURL(block.uid)}" aria-label="${ctx.t('来源', 'Source')}">↗</a>`, children: block.children.map(convert), payload: { fold: 0 } });
  let root: MapNode = { content: html(outline.title), children: outline.children.map(convert) };
  const map = Markmap.create(svg, { duration: 200, maxWidth: 340, autoFit: true, pan: true, zoom: true }, root);
  const refresh = async () => { await map.setData(root); if (!disposed) await map.fit(); };
  const action = (fn: () => void | Promise<void>) => { void Promise.resolve().then(fn).catch(error => { if (!disposed) status.textContent = errorText(error); }); };
  toolbar.append(button(ctx, '适配视图', 'Fit view', () => action(() => map.fit())), button(ctx, '放大', 'Zoom in', () => action(() => map.rescale(1.25))), button(ctx, '缩小', 'Zoom out', () => action(() => map.rescale(0.8))));
  const fold = (item: MapNode, value: number) => { item.payload = { fold: value }; item.children.forEach(child => fold(child, value)); };
  toolbar.append(button(ctx, '全部展开', 'Expand all', () => { fold(root, 0); action(refresh); }), button(ctx, '折叠子树', 'Collapse subtrees', () => { root.children.forEach(child => fold(child, 1)); action(refresh); }));
  selector.onchange = () => { const source = flattenOutline(outline.children).find(block => block.uid === selector.value); root = source ? convert(source) : { content: html(outline.title), children: outline.children.map(convert) }; action(refresh); };
  const follow = (event: Event) => {
    const anchor = (event.target as Element).closest?.('a'); if (!anchor) return;
    const href = anchor.getAttribute('href') ?? anchor.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    const uid = href?.match(/\/page\/([^/?#]+)/)?.[1];
    if (uid && (outline.blocks.has(decodeURIComponent(uid)) || [...outline.pageUids.values()].includes(decodeURIComponent(uid)))) { event.preventDefault(); event.stopPropagation(); action(() => ctx.roam.open(decodeURIComponent(uid))); }
  }; svg.addEventListener('click', follow);
  toolbar.append(button(ctx, '导出 SVG 图像', 'Export SVG image', () => action(async () => {
    const copy = svg.cloneNode(true) as SVGSVGElement; copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', `${svg.clientWidth}`); copy.setAttribute('height', `${svg.clientHeight}`);
    const embedded = document.createElementNS('http://www.w3.org/2000/svg', 'style'); embedded.textContent = style.textContent; copy.prepend(embedded);
    for (const image of copy.querySelectorAll('img')) {
      if (image.src.startsWith('data:')) continue;
      const response = await fetch(image.src, { credentials: 'omit' }); if (!response.ok) throw new Error(ctx.t('图像下载失败，无法生成完整 SVG。', 'Image download failed; a complete SVG cannot be exported.'));
      const blob = await response.blob(); image.src = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob); });
    }
    if (disposed) return;
    downloadBlob(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml;charset=utf-8' }), `${outline.title.replace(/[/\\:*?"<>|]/g, '_')}.svg`);
    status.textContent = ctx.t('已导出当前可见视图。', 'Exported the currently visible view.');
  })));
  status.textContent = ctx.t('点击圆点折叠；用上方选择器聚焦子树；↗ 跳回来源。导出包含当前视图。', 'Click circles to fold; focus a subtree above; ↗ opens the source. Export includes the current view.');
  return () => { disposed = true; svg.removeEventListener('click', follow); map.destroy(); };
}
