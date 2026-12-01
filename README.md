# Roam Suite: Graph Doctor

**Find what quietly broke in your [Roam Research](https://roamresearch.com) graph — duplicate spellings, deleted block references, empty linked pages — and fix it with a preview and one-click undo.**

![Graph Doctor](docs/media/hero.webp)

**▶ Watch the 1:28 walkthrough on YouTube** (this extension starts at 0:07): [https://youtu.be/9U-l6uJ6n90?t=7](https://youtu.be/9U-l6uJ6n90?t=7)

[![Roam Suite 1.0 walkthrough](docs/media/video-thumbnail.webp)](https://youtu.be/9U-l6uJ6n90?t=7)

[简体中文说明](README.zh-CN.md)

## Why

- **A health score you can act on.** 0–100, counting only certain problems: broken block references, unresolved pages and duplicate spellings. Empty or isolated pages are listed for review but never lower the score.
- **Duplicate spellings, merged properly.** `Customer Interview`, `customer interviews` and `Customer interviews` split your references across three pages. Pick the spelling to keep; every `[[link]]`, `#tag`, `#[[tag]]`, alias and `attribute::` is re-pointed, and the emptied pages are removed.
- **Every fix is previewed and undoable.** You see each changed block as a word-level diff before anything is written. The change log keeps your last 20 fixes; **Undo** restores the exact text, and removed pages come back with their original UID.
- **Understands Roam.** Ignores code, Roam's own pages (`TODO`, `DONE`, `embed`…), attribute pages, pages used only as `#tags`, `roam/*`, and optionally daily notes.
- **Native and fast.** Opens as a Roam page from the top bar (with a badge of open problems) or a page's context menu. 100,000 blocks are analysed in about a third of a second without freezing the page.
- **English and 简体中文**.

## Install

1. In Roam, open **Roam Depot** from the left sidebar.
2. Search for **Roam Suite: Graph Doctor** and click **Install**.
3. Click the pulse icon in the top bar.

## Using it

### Merge duplicate spellings

![Merge duplicate spellings](docs/media/merge.gif)

1. Click the **pulse icon** in the top bar (or right-click a page title → *Graph Doctor: Check this page*).
2. Under **Duplicate spellings**, each group shows its spellings and how often each is used. Choose the one to keep.
3. Click **Merge**, review the preview, and **Apply**.
4. Changed your mind? **Change log → Undo**.

### Remove broken block references

![Remove broken block references](docs/media/broken.gif)

A `((reference))` to a deleted block renders as nothing. **Remove all…** previews and removes them (or click a finding to open the block and fix it yourself — Shift-click opens it in the sidebar).

### Tags

![Tag inventory](docs/media/tags.gif)

The **Tags** tab lists every `#tag` with the number of blocks that use it, and offers **Use #design** where a tag is a spelling variant of another.

### Settings

*Settings → Roam Suite: Graph Doctor*: pages to ignore (exact titles, or a prefix ending in `*`; `roam/*` is always ignored), ignore daily notes, list isolated pages. The top-bar badge refreshes once a day in the background.

## What it writes

Nothing until you click **Apply** in a preview. Each applied fix is recorded (block UIDs, old and new text) in the extension's settings so it can be undone.

## Credits

Detection ideas adapted from [logseq-link-health](https://github.com/JUDESTRAHM/logseq-link-health) by JUDESTRAHM (MIT, notice in `licenses/`).

Part of **Roam Suite**: [Graph Doctor](https://github.com/dragonforce2010/roam-suite-graph-doctor) · [Living Mindmap & PDF](https://github.com/dragonforce2010/roam-suite-living-mindmap) · [Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes)

## Build from source

Roam Depot runs `build.sh` at the repository root, which builds the unminified
`extension.js` from `source/` (this extension's package, the shared packages it imports,
their unit tests and upstream provenance in `source/docs/upstreams/`). To reproduce:

```bash
./build.sh
shasum -a 256 extension.js   # matches sha256 in build.json
```
