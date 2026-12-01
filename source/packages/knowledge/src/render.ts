import katex from 'katex';
import { extractReferences, taskMarker } from './references.ts';
import { parseMarkdownTable } from './table.ts';
import type { Outline, OutlineNode } from './tree.ts';

export function safeURL(value: string): string | undefined {
  try { const url = new URL(value, location.href); return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : undefined; } catch { return undefined; }
}
export function sourceURL(uid: string): string {
  const base = location.href.split('#')[0], graph = location.hash.match(/^#\/(?:app|offline)\/([^/]+)/)?.[1];
  return graph ? `${base}#/app/${graph}/page/${encodeURIComponent(uid)}` : `${base}#/?page=${encodeURIComponent(uid)}`;
}
const add = (parent: Node, text: string) => parent.appendChild(document.createTextNode(text));

/** Render only known inline syntax; notebook HTML never reaches innerHTML. */
export function renderInline(parent: HTMLElement, text: string, outline: Outline, seen = new Set<string>(), depth = 0): void {
  const refs = new Map(extractReferences(text).map(ref => [ref.start, ref]));
  let plain = '';
  const flush = () => { if (plain) { add(parent, plain); plain = ''; } };
  for (let i = 0; i < text.length;) {
    const task = taskMarker(text.slice(i));
    if (task) { flush(); const box = document.createElement('span'); box.className = 'rps-task'; box.textContent = task.done ? '☑ ' : '☐ '; parent.append(box); i += task.length; continue; }
    const ref = refs.get(i);
    if (ref) {
      flush(); const link = document.createElement('a');
      if (ref.kind === 'block') {
        link.href = sourceURL(ref.value); const target = outline.blocks.get(ref.value);
        if (target && depth < 5 && !seen.has(ref.value)) renderInline(link, target.text, outline, new Set([...seen, ref.value]), depth + 1);
        else link.textContent = `((${ref.value}))`;
      } else {
        const uid = outline.pageUids.get(ref.value);
        if (uid) link.href = sourceURL(uid);
        link.textContent = `${ref.kind === 'tag' ? '#' : ''}${ref.value}`;
      }
      parent.append(link); i = ref.end; continue;
    }
    const rest = text.slice(i);
    const code = rest.match(/^(`+)([\s\S]*?)\1/);
    if (code) { flush(); const element = document.createElement('code'); element.textContent = code[2]; parent.append(element); i += code[0].length; continue; }
    const image = rest.match(/^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/(?:png|jpeg|gif|webp);base64,[^)]+)\)/);
    if (image) {
      flush(); const element = document.createElement('img'); element.alt = image[1]; element.crossOrigin = 'anonymous'; element.src = image[2]; element.style.maxWidth = '100%'; element.dataset.rpsAtomic = 'true'; parent.append(element); i += image[0].length; continue;
    }
    const link = rest.match(/^\[([^\]]+)\]\(([^\s)]+)\)/);
    if (link) {
      flush(); const element = document.createElement('a'); const href = safeURL(link[2]);
      if (href) element.href = href; element.textContent = link[1]; parent.append(element); i += link[0].length; continue;
    }
    const math = rest.match(/^\$\$([\s\S]+?)\$\$/) ?? rest.match(/^\$([^$\n]+)\$/);
    if (math) {
      flush(); const element = document.createElement('span');
      try {
        // Only trusted KaTeX output is parsed. trust:false rejects HTML/URL extensions.
        const parsed = new DOMParser().parseFromString(katex.renderToString(math[1], { throwOnError: true, trust: false, displayMode: math[0].startsWith('$$'), output: 'htmlAndMathml' }), 'text/html');
        element.append(...Array.from(parsed.body.childNodes));
      } catch { element.textContent = math[0]; }
      parent.append(element); i += math[0].length; continue;
    }
    const bold = rest.match(/^\*\*([^*]+)\*\*/);
    if (bold) { flush(); const element = document.createElement('strong'); renderInline(element, bold[1], outline, seen, depth + 1); parent.append(element); i += bold[0].length; continue; }
    if (text[i] === '\n') { flush(); parent.append(document.createElement('br')); i++; continue; }
    if (text[i] === '\\' && i + 1 < text.length) { plain += text[i + 1]; i += 2; continue; }
    plain += text[i++];
  }
  flush();
}

export function renderBlockText(parent: HTMLElement, text: string, outline: Outline): void {
  const table = parseMarkdownTable(text);
  if (table) {
    if (table.before) renderBlockText(parent, table.before, outline);
    const element = document.createElement('table');
    table.cells.forEach((row, index) => { const tr = document.createElement('tr'); tr.dataset.rpsAtomic = 'true'; row.forEach((cell, col) => { const td = document.createElement(index ? 'td' : 'th'); td.style.textAlign = table.align[col] || 'left'; renderInline(td, cell, outline); tr.append(td); }); element.append(tr); });
    parent.append(element); if (table.after) renderBlockText(parent, table.after, outline); return;
  }
  const fence = /(^|\n)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)(?:\n\2[ \t]*(?=\n|$)|$)/g;
  let cursor = 0, match: RegExpExecArray | null;
  while ((match = fence.exec(text))) {
    if (match.index > cursor) { const part = document.createElement('div'); renderInline(part, text.slice(cursor, match.index), outline); parent.append(part); }
    const pre = document.createElement('pre'), code = document.createElement('code'); code.textContent = match[4]; pre.append(code); parent.append(pre); cursor = fence.lastIndex;
  }
  if (cursor < text.length || !text) { const part = document.createElement('div'); renderInline(part, text.slice(cursor), outline); parent.append(part); }
}

export function renderOutline(article: HTMLElement, outline: Outline, bullets = true): void {
  const title = document.createElement('h1'); title.textContent = outline.title; article.append(title);
  const visit = (nodes: OutlineNode[], parent: HTMLElement, depth: number) => {
    const list = document.createElement(bullets ? 'ul' : 'div'); parent.append(list);
    for (const block of nodes) {
      const row = document.createElement(bullets ? 'li' : 'section'); row.dataset.rpsSource = block.uid;
      if (!bullets) row.style.marginLeft = `${Math.min(depth, 8) * 14}px`;
      if (/^\s*\{\{(?:\[\[table\]\]|table)\}\}\s*$/i.test(block.text)) {
        const table = document.createElement('table');
        const paths = (node: OutlineNode, path: OutlineNode[]): OutlineNode[][] => node.children.length ? node.children.flatMap(child => paths(child, [...path, node])) : [[...path, node]];
        for (const path of block.children.flatMap(child => paths(child, []))) {
          const tr = document.createElement('tr'); tr.dataset.rpsAtomic = 'true';
          for (const cell of path) { const td = document.createElement('td'); renderBlockText(td, cell.text, outline); tr.append(td); }
          table.append(tr);
        }
        row.append(table); list.append(row);
      } else { renderBlockText(row, block.text, outline); list.append(row); visit(block.children, row, depth + 1); }
    }
  };
  visit(outline.children, article, 0);
}
