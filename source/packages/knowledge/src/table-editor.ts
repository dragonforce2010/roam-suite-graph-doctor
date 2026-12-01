import type { GraphBlock, PluginContext } from '../../core/src/types.ts';
import { normalizeTable, parseClipboardTable, findMarkdownTables, pasteCells, readNativeTable, replaceMarkdownTable, serializeMarkdownTable, serializeTSV, type MarkdownTable, type NativeCell, type NativeTable, type TableData } from './table.ts';
import { node, button, currentSource, errorText, stylePanel } from './ui.ts';

export function openTableEditor(ctx: PluginContext): void {
  ctx.openPanel('表格编辑器', 'Table editor', body => {
    stylePanel(body);
    const label = node('label', ctx.t('表格所在块的 UID', 'UID of the block containing the table')), source = node('input'); source.value = currentSource(); source.style.width = '100%'; label.append(source); body.append(label);
    const status = node('p'); status.className = 'rps-status'; status.setAttribute('role', 'status');
    const toolbar = node('div'); toolbar.className = 'rps-toolbar';
    const tableSelector = node('select'); tableSelector.hidden = true; tableSelector.setAttribute('aria-label', ctx.t('选择块中的表格', 'Choose table in the block'));
    const grid = node('div'); grid.style.overflowX = 'auto';
    const preview = node('details'), summary = node('summary', ctx.t('保存预览', 'Save preview')), code = node('pre'); preview.append(summary, code);
    const confirmation = node('label'), confirm = node('input'); confirm.type = 'checkbox'; confirmation.append(confirm, document.createTextNode(ctx.t('确认删除预览中列出的原生块（包含其内容）', 'Confirm deletion of the exact native blocks listed in the preview'))); confirmation.hidden = true;
    let loaded: GraphBlock | undefined, markdown: MarkdownTable | undefined, native: NativeTable | undefined, data: TableData = normalizeTable([['', ''], ['', '']]), ids: (NativeCell | undefined)[][] = [], mode: 'markdown' | 'native' | 'new' | undefined;
    let focused = [0, 0], busy = false, disposed = false;
    source.oninput = () => { loaded=undefined;mode=undefined;native=undefined;markdown=undefined;grid.replaceChildren();status.textContent=ctx.t('目标已改变，请重新载入。','Target changed. Load the new source before editing.'); };
    const requireEditable = () => !!mode && !busy;
    const removed = () => native?.rows.flat().filter(cell => !ids.flat().some(kept => kept?.uid === cell.uid)) ?? [];
    const updatePreview = () => {
      const removals = removed(); confirmation.hidden = !removals.length;
      code.textContent = mode === 'native'
        ? `${ctx.t('原生路径表；保留现有单元格的 UID。', 'Native path table; retained cells keep their UIDs.')}\n${serializeTSV(data.cells)}\n${removals.length ? ctx.t('将删除：', 'Will delete:') + '\n' + removals.map(cell => `${cell.uid}: ${cell.text}`).join('\n') : ctx.t('没有块删除。', 'No block deletions.')}`
        : markdown ? replaceMarkdownTable(markdown, data) : serializeMarkdownTable(data);
    };
    const invalidateConfirmation = () => { confirm.checked = false; updatePreview(); };
    const rerender = (row?: number, col?: number) => {
      grid.replaceChildren(); const table = node('table'); grid.append(table);
      data.cells.forEach((values, r) => {
        const tr = node('tr'); table.append(tr);
        values.forEach((value, c) => {
          const td = node('td'), input = node('textarea'); input.value = value; input.rows = 2; input.dataset.row = String(r); input.dataset.col = String(c); input.setAttribute('aria-label', ctx.t(`第 ${r + 1} 行，第 ${c + 1} 列`, `Row ${r + 1}, column ${c + 1}`));
          input.onfocus = () => { focused = [r, c]; };
          input.oninput = () => { data.cells[r][c] = input.value; invalidateConfirmation(); };
          input.onkeydown = event => {
            if (event.key !== 'Tab' && !(event.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key))) return;
            event.preventDefault(); let nextR = r, nextC = c;
            if (event.key === 'Tab') { const at = r * data.cells[0].length + c + (event.shiftKey ? -1 : 1); nextR = Math.floor(at / data.cells[0].length); nextC = (at % data.cells[0].length + data.cells[0].length) % data.cells[0].length; }
            else { nextR += event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0; nextC += event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; }
            if (nextR < 0 || nextR >= data.cells.length || nextC < 0 || nextC >= data.cells[0].length) return;
            grid.querySelector<HTMLTextAreaElement>(`textarea[data-row="${nextR}"][data-col="${nextC}"]`)?.focus();
          };
          input.onpaste = event => {
            const plain = event.clipboardData?.getData('text/plain') ?? '';
            const rich = event.clipboardData?.getData('text/html') ?? '';
            try {
              let incoming: string[][];
              if (rich.includes('<table')) {
                const parsed = new DOMParser().parseFromString(rich, 'text/html'); const rows = [...parsed.querySelectorAll('table tr')];
                if (rows.some(row => [...row.querySelectorAll('th,td')].some(cell => cell.getAttribute('rowspan') && cell.getAttribute('rowspan') !== '1' || cell.getAttribute('colspan') && cell.getAttribute('colspan') !== '1'))) throw new Error(ctx.t('合并单元格不能无损粘贴，请先取消合并。', 'Unmerge merged cells before pasting to preserve data.'));
                incoming = rows.map(row => [...row.querySelectorAll('th,td')].map(cell => { cell.querySelectorAll('br').forEach(br => br.replaceWith('\n')); return cell.textContent ?? ''; }));
              } else { const table = parseClipboardTable(plain); if (!table) return; incoming = table; }
              event.preventDefault(); data = pasteCells(data, incoming, r, c); ids = data.cells.map((values, nr) => values.map((_, nc) => ids[nr]?.[nc])); invalidateConfirmation(); rerender(r, c);
            } catch (error) { event.preventDefault(); status.textContent = errorText(error); }
          };
          td.append(input); tr.append(td);
        });
      });
      if (row !== undefined && col !== undefined) grid.querySelector<HTMLTextAreaElement>(`textarea[data-row="${row}"][data-col="${col}"]`)?.focus();
      updatePreview();
    };
    const load = async () => {
      if (busy) return;
      busy = true; status.textContent = ctx.t('读取表格…', 'Loading table…');
      loaded=undefined;mode=undefined;
      try {
        const uid = source.value.trim().replace(/^\(\(|\)\)$/g, ''); const block = await ctx.roam.getBlock(uid);
        if (!block) throw new Error(ctx.t('未找到块。请填入表格块 UID。', 'Block not found. Enter the table block UID.'));
        loaded = block; markdown = undefined; native = undefined; ids = []; tableSelector.replaceChildren(); tableSelector.hidden = true;
        if (/^\s*\{\{(?:\[\[table\]\]|table)\}\}\s*$/i.test(block.text)) {
          native = readNativeTable(block, await ctx.roam.allBlocks()); data = normalizeTable(native.rows.map(row => row.map(cell => cell.text))); ids = data.cells.map((row, r) => row.map((_, c) => native!.rows[r]?.[c])); mode = 'native';
        } else {
          const tables = findMarkdownTables(block.text); markdown = tables[0];
          if (!markdown) { mode = undefined; grid.replaceChildren(); status.textContent = ctx.t('此块没有 Markdown 表格。可点击“新建子块表格”，原内容保持不变。', 'This block has no Markdown table. Choose “New child table” to preserve its content.'); return; }
          data = normalizeTable(markdown.cells, markdown.align); mode = 'markdown';
          if (tables.length > 1) {
            tableSelector.hidden = false;
            tables.forEach((_, index) => { const option = node('option', ctx.t(`表格 ${index + 1}`, `Table ${index + 1}`)); option.value = String(index); tableSelector.append(option); });
            tableSelector.onchange = () => { if (busy) return; markdown = tables[Number(tableSelector.value)]; data = normalizeTable(markdown.cells, markdown.align); confirm.checked = false; rerender(); };
          }
        }
        confirm.checked = false; rerender();
        status.textContent = ctx.t(`已载入 ${data.cells.length} 行 × ${data.cells[0].length} 列。`, `Loaded ${data.cells.length} rows × ${data.cells[0].length} columns.`);
      } catch (error) { mode = undefined; grid.replaceChildren(); status.textContent = errorText(error); }
      finally { busy = false; }
    };
    body.append(button(ctx, '载入表格', 'Load table', () => { void load(); }), button(ctx, '新建子块表格', 'New child table', () => {
      if (!loaded || busy) { status.textContent = ctx.t('请先载入目标父块。', 'Load the parent block first.'); return; }
      mode = 'new'; markdown = undefined; native = undefined; ids = []; data = normalizeTable([['Column 1', 'Column 2'], ['', '']]); rerender(); status.textContent = ctx.t('保存后在所选块下创建新表格。', 'Saving creates a new table under the selected block.');
    }));
    const mutate = (fn: () => void, next: () => [number, number] = () => [focused[0], focused[1]]) => { if (!requireEditable()) return; fn(); data = normalizeTable(data.cells, data.align); ids = data.cells.map((row, r) => row.map((_, c) => ids[r]?.[c])); invalidateConfirmation(); const [r, c] = next(); rerender(Math.min(r, data.cells.length - 1), Math.min(c, data.cells[0].length - 1)); };
    toolbar.append(button(ctx, '在下方插入行', 'Insert row below', () => mutate(() => { data.cells.splice(focused[0] + 1, 0, data.cells[0].map(() => '')); ids.splice(focused[0] + 1, 0, []); }, () => [focused[0] + 1, focused[1]])), button(ctx, '在右侧插入列', 'Insert column right', () => mutate(() => { data.cells.forEach(row => row.splice(focused[1] + 1, 0, '')); ids.forEach(row => row.splice(focused[1] + 1, 0, undefined)); data.align.splice(focused[1] + 1, 0, ''); }, () => [focused[0], focused[1] + 1])));
    toolbar.append(button(ctx, '删除当前行', 'Remove current row', () => mutate(() => { if (data.cells.length <= 1) return; data.cells.splice(focused[0], 1); ids.splice(focused[0], 1); focused[0] = Math.min(focused[0], data.cells.length - 1); })), button(ctx, '删除当前列', 'Remove current column', () => mutate(() => { if (data.cells[0].length <= 1) return; data.cells.forEach(row => row.splice(focused[1], 1)); ids.forEach(row => row.splice(focused[1], 1)); data.align.splice(focused[1], 1); focused[1] = Math.min(focused[1], data.cells[0].length - 1); })));
    const align = node('select'); align.setAttribute('aria-label', ctx.t('当前列对齐方式', 'Current column alignment'));
    for (const [value, zh, en] of [['', '默认对齐', 'Default alignment'], ['left', '左对齐', 'Left'], ['center', '居中', 'Center'], ['right', '右对齐', 'Right']]) { const option = node('option', ctx.t(zh, en)); option.value = value; align.append(option); }
    align.onchange = () => { if (mode === 'native') { status.textContent = ctx.t('原生表格不存储 Markdown 对齐信息。', 'Native tables do not store Markdown alignment metadata.'); return; } data.align[focused[1]] = align.value as TableData['align'][number]; updatePreview(); }; toolbar.append(align);
    const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); status.textContent = ctx.t('已复制。', 'Copied.'); } catch (error) { status.textContent = errorText(error); } };
    toolbar.append(button(ctx, '复制 Markdown', 'Copy Markdown', () => { void copy(serializeMarkdownTable(data)); }), button(ctx, '复制 TSV', 'Copy TSV', () => { void copy(serializeTSV(data.cells)); }));
    const save = button(ctx, '保存表格', 'Save table', () => { void apply(); });
    const apply = async () => {
      if (!loaded || !mode || busy) return;
      const deletions = removed(); if (deletions.length && !confirm.checked) { preview.open = true; status.textContent = ctx.t('请先核对预览并确认要删除的原生块。', 'Review and confirm the exact native blocks to delete.'); return; }
      busy = true; save.disabled = true;
      grid.querySelectorAll('textarea').forEach(input => { input.disabled = true; });
      const savedData = normalizeTable(data.cells.map(row => [...row]), [...data.align]);
      const savedIds = ids.map(row => row.map(cell => cell ? { ...cell } : undefined));
      try {
        const current = await ctx.roam.getBlock(loaded.uid);
        if (!current || current.text !== loaded.text) throw new Error(ctx.t('来源已被其他操作修改。请重新载入后合并。', 'The source changed. Reload and merge your edits.'));
        if (mode === 'markdown' && markdown) await ctx.roam.updateBlock(loaded.uid, replaceMarkdownTable(markdown, savedData));
        else if (mode === 'new') { const uid = await ctx.roam.createBlock(loaded.uid, serializeMarkdownTable(savedData)); source.value = uid; }
        else if (native) {
          const live = readNativeTable(current, await ctx.roam.allBlocks());
          if (JSON.stringify(live) !== JSON.stringify(native)) throw new Error(ctx.t('原生表格结构或内容已变化。请重新载入。', 'The native table structure or content changed. Reload before saving.'));
          for (let r = 0; r < savedData.cells.length; r++) {
            let parent = native.rootUid;
            for (let c = 0; c < savedData.cells[r].length; c++) {
              if(disposed)throw new Error(ctx.t('面板已关闭，后续写入已停止。重新载入以检查已保存部分。','Panel closed. Remaining writes stopped; reload to inspect completed changes.'));
              const cell = savedIds[r]?.[c]; let uid: string;
              if (cell) {
                const fresh=await ctx.roam.getBlock(cell.uid);
                if(!fresh || fresh.text!==cell.text)throw new Error(ctx.t('单元格已被其他操作修改。已停止剩余写入。','A cell changed during save. Remaining writes stopped.'));
                uid = cell.uid; await ctx.roam.moveBlock(uid, parent, c ? 0 : r); if (cell.text !== savedData.cells[r][c]) await ctx.roam.updateBlock(uid, savedData.cells[r][c]);
              }
              else uid = await ctx.roam.createBlock(parent, savedData.cells[r][c], c ? 0 : r);
              parent = uid;
            }
          }
          // Retained descendants are moved first. Delete deepest removed cells first.
          for (const cell of [...deletions].reverse()) {
            if(disposed)throw new Error(ctx.t('面板已关闭，剩余删除已停止。','Panel closed. Remaining deletions stopped.'));
            const fresh=await ctx.roam.getBlock(cell.uid);
            if(!fresh)continue;
            if(fresh.text!==cell.text || fresh.children?.length)throw new Error(ctx.t('待删单元格有新内容或子块，已保留并停止删除。','A cell to delete contains changed text or new children. It was preserved.'));
            await ctx.roam.deleteBlock(cell.uid);
          }
        }
        if (!disposed) { status.textContent = ctx.t('已保存并回读。', 'Saved and verified.'); busy = false; await load(); }
      } catch (error) { if (!disposed) status.textContent = `${errorText(error)}\n${ctx.t('若部分写入已完成，重新载入以查看当前状态；不会自动覆盖。', 'If some writes completed, reload to inspect the current state. No automatic overwrite is attempted.')}`; }
      finally { busy = false; save.disabled = false; grid.querySelectorAll('textarea').forEach(input => { input.disabled = false; }); }
    };
    body.append(tableSelector, toolbar, status, grid, preview, confirmation, save);
    body.append(node('p', ctx.t('Tab / Shift+Tab 移动单元格；Alt+方向键导航。支持 TSV、Markdown 和无合并单元格的 HTML 表格粘贴。原生表格采用“每条路径是一行，每层是一个单元格”；分叉路径会拒绝编辑以保护结构。Markdown 转原生不会自动执行，复制导出始终保留来源。', 'Tab / Shift+Tab moves between cells; Alt+arrows navigates. Paste TSV, Markdown, or HTML tables without merged cells. Native tables use one path per row and one depth per cell; branching paths are rejected to preserve structure. Markdown is not automatically converted to native tables; copying always preserves the source.')));
    return () => { disposed = true; };
  });
}
