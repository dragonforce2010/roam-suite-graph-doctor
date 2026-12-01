# Roam Suite: Knowledge

**Mind maps, a tag browser, a table editor and real PDF export for [Roam Research](https://roamresearch.com), ported from four popular Logseq plugins.**

![Knowledge: a page as a mind map](docs/media/hero.webp)

**▶ Watch the 2:40 walkthrough on YouTube** (this extension starts at 0:38): [https://youtu.be/ux15_PK0hUc?t=38](https://youtu.be/ux15_PK0hUc?t=38)

[![Roam Suite walkthrough video](docs/media/video-thumbnail.webp)](https://youtu.be/ux15_PK0hUc?t=38)

[简体中文说明](README.zh-CN.md)

## Why

- **Mind map any page or block.** Headings, nested blocks, block references, tables and KaTeX math render as a zoomable map. Fold branches, focus a subtree, jump back to the source block, export the view as SVG.
- **Tag browser.** Every `#tag` in your graph with its usage count, searchable and sortable. Code blocks, escaped hashtags and URL fragments are not counted.
- **Table editor.** Edit Markdown tables (or Roam's native `{{table}}`) in a grid: insert/remove rows and columns, align columns, paste from a spreadsheet. Text around the table is preserved byte for byte.
- **PDF export.** Preview a page or block and download an actual multi-page PDF with links, page numbers, images, code and maths — including Chinese, Japanese and Korean text.
- **English and 简体中文** interface. Scanning and previews are read-only; only *Save table* writes to your graph.

## Install

1. In Roam, open **Roam Depot** from the left sidebar.
2. Search for **Roam Suite: Knowledge** and click **Install**.
3. Press `Cmd/Ctrl + P` and type **Roam Suite** to see its commands.

## Using it

### Mind map

![Mind map](docs/media/mindmap.gif)

1. Run **[Roam Suite] Mindmap: open page or block**.
2. Type a page title (or paste a block UID) and click **Load mindmap**.
3. Click a node's circle to fold or unfold it; scroll to zoom and drag to pan.
4. Use the toolbar to focus the selected subtree, open the source block (↗) or **Export SVG**.

### Tags

![Tag browser](docs/media/tags.gif)

Run **[Roam Suite] Tags: browse and count**. Type to filter, switch between *By usage* and *By name*, and click **Open tag page** on any row. **Refresh** rescans after you edit.

### Table editor

![Table editor](docs/media/table.gif)

1. Copy the UID of the block that contains the table (block menu → *Copy block ref*, then drop the brackets).
2. Run **[Roam Suite] Table: edit Markdown or native table**, paste the UID and click **Load table**. If a block has several tables, pick one.
3. Edit cells directly; use **Insert row below / Insert column right / Remove current row / Remove current column** and the column alignment menu. Pasting tab-separated text or an HTML table fills the grid.
4. Click **Save table**. Only the table changes — the text before and after it is left untouched. For native tables, deletions are listed for you to confirm first.

**Copy Markdown / Copy TSV** export the grid without saving.

### PDF export

![PDF export](docs/media/pdf.gif)

1. Run **[Roam Suite] Export: configurable PDF**.
2. Enter a page title or block UID and choose paper size, orientation, margins, font size, bullets and page numbers.
3. Click **Load preview**, then **Generate PDF**. Long pages are split on blank lines, never through a line of text, an image or a table row.

Links stay clickable in the PDF. For CJK text the browser's fonts are used; you can load a local font file for a specific look.

## What it writes

Only **Save table** changes a block. Everything else reads your graph and leaves it as is. Settings live in the extension's own settings.

## Credits

Adapted from these MIT-licensed projects (full notices in `licenses/`):

- [logseq-plugin-mark-map](https://github.com/vipzhicheng/logseq-plugin-mark-map) by 鸿则, using [markmap](https://github.com/markmap/markmap) by Gerald
- [logseq-plugin-tags](https://github.com/gidongkwon/logseq-plugin-tags) by Gidong Kwon
- [logseq-plugin-markdown-table](https://github.com/haydenull/logseq-plugin-markdown-table) by Hayden Chen
- [logseq-pdf-export](https://github.com/sawhney17/logseq-pdf-export) by Aryan Sawhney

Bundled libraries: markmap, KaTeX, jsPDF and html2canvas (their licenses are in `licenses/dependencies/`).

Part of **Roam Suite**: [Navigation](https://github.com/dragonforce2010/roam-suite-navigation) · [Knowledge](https://github.com/dragonforce2010/roam-suite-knowledge) · [Tasks](https://github.com/dragonforce2010/roam-suite-tasks) · [Metrics](https://github.com/dragonforce2010/roam-suite-metrics) · [Graph Health](https://github.com/dragonforce2010/roam-suite-graph-health) · [Audio](https://github.com/dragonforce2010/roam-suite-audio)
