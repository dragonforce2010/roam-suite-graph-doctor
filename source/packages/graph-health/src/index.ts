import { definePlugin } from '../../core/src/index.ts';
import type { HealthOptions, HealthReport, FindingKind } from './analyze.ts';
import { defaultOptions, scanGraph } from './analyze.ts';

export default definePlugin({ id: 'roam-graph-health', title: ['图谱体检', 'Graph health'], setup(ctx) {
  ctx.command('图谱体检：只读扫描', 'Graph health: read-only scan', () => {
    ctx.openPanel('图谱体检', 'Graph health', body => {
      const intro = document.createElement('p'); intro.textContent = ctx.t('仅扫描，不修改图谱。空页和独立页只是待检查候选。', 'Read-only scan. Empty and isolated pages are review candidates, not errors.'); body.append(intro);
      const saved = ctx.storage.get<HealthOptions>('options', defaultOptions);
      const label = document.createElement('label'); label.textContent = ctx.t('忽略页面：每行一个精确标题，或以 * 结尾的前缀', 'Ignore pages: one exact title or prefix ending in * per line');
      const exclusions = document.createElement('textarea'); exclusions.value = saved.exclusions.join('\n'); exclusions.rows = 4; exclusions.style.width = '100%'; label.append(exclusions); body.append(label);
      const checks = document.createElement('div');
      const check = (zh: string, en: string, value: boolean) => { const item = document.createElement('label'), input = document.createElement('input'); input.type = 'checkbox'; input.checked = value; item.append(input, document.createTextNode(ctx.t(zh, en))); checks.append(item); return input; };
      const journals = check('忽略每日笔记', 'Ignore daily notes', saved.ignoreJournals);
      const orphans = check('包含孤立候选', 'Include isolated candidates', saved.includeOrphans); body.append(checks);
      const start = document.createElement('button'); start.textContent = ctx.t('开始扫描', 'Start scan');
      const cancel = document.createElement('button'); cancel.textContent = ctx.t('取消', 'Cancel'); cancel.disabled = true;
      const download = document.createElement('button'); download.textContent = ctx.t('下载 JSON 报告', 'Download JSON report'); download.disabled = true;
      body.append(start, cancel, download);
      const status = document.createElement('p'); status.setAttribute('role', 'status'); body.append(status);
      const filter = document.createElement('select'); filter.setAttribute('aria-label', ctx.t('结果类型', 'Finding type'));
      const kinds: [string, string, string][] = [['all', '所有结果', 'All findings'], ['invalid-block-reference', '失效块引用', 'Invalid block references'], ['missing-page-reference', '未找到页面', 'Unresolved pages'], ['empty-referenced-page', '空被引页面', 'Referenced empty pages'], ['orphan-candidate', '孤立候选', 'Isolated candidates']];
      for (const [value, zh, en] of kinds) { const option = document.createElement('option'); option.value = value; option.textContent = ctx.t(zh, en); filter.append(option); }
      body.append(filter);
      const results = document.createElement('div'); body.append(results);
      let controller: AbortController | undefined, report: HealthReport | undefined, disposed = false;
      const reason = (kind: FindingKind) => ({
        'invalid-block-reference': ctx.t('块 UID 不在当前可见图谱中，可能已删除或无访问权限。', 'Block UID is absent from the visible graph; it may be deleted or inaccessible.'),
        'missing-page-reference': ctx.t('引用标题未在当前可见页面中找到。', 'Referenced title is absent from the visible pages.'),
        'empty-referenced-page': ctx.t('有外部引用，但没有非空内容；可能是有意建立的索引。', 'Has incoming references but no nonempty blocks; it may be an intentional index.'),
        'orphan-candidate': ctx.t('未发现与其他页面的可见链接；独立页面本身不是错误。', 'No visible links to other pages were found; a standalone page is not inherently wrong.'),
      })[kind];
      const render = () => {
        results.replaceChildren(); if (!report) return;
        const visible = report.findings.filter(item => filter.value === 'all' || item.kind === filter.value);
        status.textContent = ctx.t(`已扫描 ${report.scannedPages} 页、${report.scannedBlocks} 块；忽略 ${report.excludedPages} 页；当前显示 ${visible.length} 项。`, `Scanned ${report.scannedPages} pages and ${report.scannedBlocks} blocks; excluded ${report.excludedPages} pages; showing ${visible.length} findings.`);
        if (!visible.length) { const empty = document.createElement('p'); empty.textContent = ctx.t('此筛选没有结果。', 'No findings match this filter.'); results.append(empty); }
        const list = document.createElement('ol'); results.append(list);
        // Render progressively for large graphs without constructing a huge DOM in one frame.
        let position = 0;
        const batch = () => {
          if (disposed) return;
          for (const item of visible.slice(position, position + 150)) {
            const li = document.createElement('li'), open = document.createElement('button'); open.textContent = item.sourcePage ? `${item.sourcePage} · ${item.target}` : item.title;
            open.onclick = () => { void ctx.roam.open(item.sourceUid ?? item.uid).catch(error => ctx.notice(String(error), String(error), true)); };
            const detail = document.createElement('p'); detail.textContent = `${reason(item.kind)} ${item.sourceUid ? item.title.slice(0, 240) : ctx.t(`引用数：${item.references}`, `References: ${item.references}`)}`;
            li.append(open, detail); list.append(li);
          }
          position += 150; if (position < visible.length && list.isConnected) setTimeout(batch, 0);
        }; batch();
      };
      filter.onchange = render;
      start.onclick = async () => {
        controller?.abort(); controller = new AbortController(); const signal = controller.signal;
        const options: HealthOptions = { exclusions: exclusions.value.split('\n').map(value => value.trim()).filter(Boolean), ignoreJournals: journals.checked, includeOrphans: orphans.checked };
        start.disabled = true; cancel.disabled = false; download.disabled = true; report = undefined; results.replaceChildren(); status.textContent = ctx.t('正在读取图谱…', 'Reading graph…');
        try {
          await ctx.storage.set('options', options);
          const [pages, blocks] = await Promise.all([ctx.roam.allPages(), ctx.roam.allBlocks()]);
          if (signal.aborted) return;
          report = await scanGraph(pages, blocks, options, signal, percent => { if (!disposed) status.textContent = ctx.t(`扫描中 ${percent}%`, `Scanning ${percent}%`); });
          if (!disposed) { render(); download.disabled = false; }
        } catch (error) { if (!disposed) status.textContent = signal.aborted ? ctx.t('扫描已取消。', 'Scan cancelled.') : ctx.t(`扫描失败：${String(error)}`, `Scan failed: ${String(error)}`); }
        finally { if (!disposed) { start.disabled = false; cancel.disabled = true; } }
      };
      cancel.onclick = () => controller?.abort();
      download.onclick = () => {
        if (!report) return; const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
        const link = document.createElement('a'); link.href = url; link.download = 'roam-graph-health.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      return () => { disposed = true; controller?.abort(); };
    });
  });
} });
