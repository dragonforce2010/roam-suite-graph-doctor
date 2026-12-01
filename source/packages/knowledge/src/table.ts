import type { GraphBlock } from '../../core/src/types.ts';

export type Alignment = 'left' | 'center' | 'right' | '';
export interface TableData { cells: string[][]; align: Alignment[] }
export interface MarkdownTable extends TableData { before: string; after: string }
export interface NativeCell { uid: string; text: string }
export interface NativeTable { rows: NativeCell[][]; rootUid: string }

export function normalizeTable(cells: string[][], align: Alignment[] = []): TableData {
  const width = Math.max(1, ...cells.map(row => row.length));
  return { cells: (cells.length ? cells : [['']]).map(row => Array.from({ length: width }, (_, col) => row[col] ?? '')), align: Array.from({ length: width }, (_, col) => align[col] ?? '') };
}

/** Pipe scanner respects escaped pipes and pipes in matched code spans. */
export function splitMarkdownRow(line: string): string[] {
  const value = line.trim();
  const pieces: string[] = []; let current = '', ticks = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) { current += value[i] + value[++i]; continue; }
    if (value[i] === '`') {
      let run = 1; while (value[i + run] === '`') run++;
      if (!ticks && value.indexOf('`'.repeat(run), i + run) >= 0) ticks = run;
      else if (ticks === run) ticks = 0;
      current += '`'.repeat(run); i += run - 1; continue;
    }
    if (value[i] === '|' && !ticks) { pieces.push(current.trim()); current = ''; }
    else current += value[i];
  }
  pieces.push(current.trim());
  if (value.startsWith('|')) pieces.shift();
  if (value.endsWith('|') && !/\\\|$/.test(value)) pieces.pop();
  return pieces;
}

function decodeCell(cell: string): string {
  return cell.replace(/<br\s*\/?\s*>/gi, '\n').replace(/\\([|\\])/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function encodeCell(cell: string): string {
  return cell.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r\n?|\n/g, '<br>');
}

export function parseMarkdownTable(text: string): MarkdownTable | undefined {
  const lines = text.split('\n');
  let inFence = false;
  for (let i = 1; i < lines.length; i++) {
    if (/^\s*(`{3,}|~{3,})/.test(lines[i - 1])) inFence = !inFence;
    if (inFence || !lines[i - 1].includes('|')) continue;
    const separators = splitMarkdownRow(lines[i]);
    if (!separators.length || separators.some(cell => !/^:?-{3,}:?$/.test(cell))) continue;
    const header = splitMarkdownRow(lines[i - 1]);
    if (header.length !== separators.length) continue;
    let end = i + 1; const rows = [header.map(decodeCell)];
    while (end < lines.length && lines[end].trim() && lines[end].includes('|')) {
      const row = splitMarkdownRow(lines[end]);
      // A ragged row signals ambiguous input. Refuse instead of silently changing data.
      if (row.length !== header.length) throw new Error(`Ragged Markdown table at line ${end + 1}`);
      rows.push(row.map(decodeCell)); end++;
    }
    const align: Alignment[] = separators.map(cell => cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : '');
    const startOffset = lines.slice(0, i - 1).reduce((length, line) => length + line.length + 1, 0);
    const endOffset = lines.slice(0, end).join('\n').length;
    return { ...normalizeTable(rows, align), before: text.slice(0, startOffset), after: text.slice(endOffset) };
  }
  return undefined;
}

export function serializeMarkdownTable(table: TableData): string {
  const normalized = normalizeTable(table.cells, table.align);
  const row = (values: string[]) => `| ${values.map(encodeCell).join(' | ')} |`;
  return [row(normalized.cells[0]), row(normalized.align.map(value => value === 'center' ? ':---:' : value === 'left' ? ':---' : value === 'right' ? '---:' : '---')), ...normalized.cells.slice(1).map(row)].join('\n');
}

export function findMarkdownTables(text: string): MarkdownTable[] {
  const result: MarkdownTable[] = []; let offset = 0;
  while (offset < text.length) {
    const table = parseMarkdownTable(text.slice(offset)); if (!table) break;
    const start = offset + table.before.length;
    const end = text.length - table.after.length;
    result.push({ ...table, before: text.slice(0, start), after: text.slice(end) });
    if (end <= offset) break; offset = end;
  }
  return result;
}

export function replaceMarkdownTable(original: MarkdownTable, table: TableData): string {
  return original.before + serializeMarkdownTable(table) + original.after;
}

/** TSV/CSV clipboard parser supports quoted delimiters, multiline cells and doubled quotes. */
export function parseDelimited(text: string, delimiter = '\t'): string[][] {
  if (delimiter.length !== 1) throw new Error('Delimiter must be one character');
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const value = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === '"') {
      if (quoted && value[i + 1] === '"') { cell += '"'; i++; }
      else if (quoted) quoted = false;
      else if (!cell) quoted = true;
      else cell += char;
    } else if (char === delimiter && !quoted) { row.push(cell); cell = ''; }
    else if (char === '\n' && !quoted) { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (quoted) throw new Error('Unclosed quoted clipboard cell');
  if (cell !== '' || row.length || !rows.length) { row.push(cell); rows.push(row); }
  return rows;
}
export function serializeTSV(cells: string[][]): string {
  return cells.map(row => row.map(cell => /[\t\r\n"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join('\t')).join('\n');
}
export function parseClipboardTable(text: string): string[][] | undefined {
  const markdown = parseMarkdownTable(text);
  if (markdown) return markdown.cells;
  return text.includes('\t') ? parseDelimited(text) : undefined;
}
export function pasteCells(table: TableData, incoming: string[][], row: number, col: number): TableData {
  if (row < 0 || col < 0) throw new Error('Invalid cell location');
  const cells = table.cells.map(values => [...values]);
  incoming.forEach((values, r) => { cells[row + r] ??= []; values.forEach((value, c) => { cells[row + r][col + c] = value; }); });
  return normalizeTable(cells, table.align);
}

/** Roam native tables render paths as rows, depth as columns. Branches need explicit disambiguation. */
export function readNativeTable(root: GraphBlock, allBlocks: GraphBlock[]): NativeTable {
  if (!/^\s*\{\{(?:\[\[table\]\]|table)\}\}\s*$/i.test(root.text)) throw new Error('Select a native {{[[table]]}} root block');
  const byId = new Map(allBlocks.map(block => [block.uid, block]));
  const children = (block: GraphBlock): GraphBlock[] => {
    const ids = new Set((block.children ?? []).map(child => child.uid));
    return [...byId.values()].filter(child => child.parentUid === block.uid || ids.has(child.uid)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  };
  const rows = children(root).map(start => {
    const row: NativeCell[] = []; let current: GraphBlock | undefined = start; const seen = new Set<string>();
    while (current) {
      if (seen.has(current.uid)) throw new Error('Cyclic native table');
      seen.add(current.uid); row.push({ uid: current.uid, text: current.text });
      const next = children(current);
      if (next.length > 1) throw new Error('Native table contains branching rows. Export the source first; this editor only edits single-path rows.');
      current = next[0];
    }
    return row;
  });
  return { rootUid: root.uid, rows };
}
