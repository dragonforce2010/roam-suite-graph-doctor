# Roam Suite: Graph Doctor

**Duplicate pages, broken links, typos in page names: every graph collects them. Graph Doctor points them out right under the page title, shows each fix before it happens, and can undo it.**

![Roam Suite: Graph Doctor](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/market.gif)

- 🩺 **It finds the mess for you.** Small chips under the title say what is wrong on this page.
- 👀 **You see every change first.** Nothing is written until you click Apply.
- ⚡ **One key per problem.** Press A to fix, S to skip, and the weekly clean-up is done.

![Graph Doctor](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/hero.webp)

**▶ Watch the walkthrough** (Graph Doctor starts at 0:07): [https://youtu.be/adLNlHr05ag?t=7](https://youtu.be/adLNlHr05ag?t=7)

[![Roam Suite 1.1 walkthrough](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/video-thumbnail.webp)](https://youtu.be/adLNlHr05ag?t=7)

[简体中文说明](https://github.com/dragonforce2010/roam-suite-graph-doctor/blob/main/README.zh-CN.md)

## Why it is different

| | Find & Replace | Page references counter | Alias Finder | **Graph Doctor** |
|---|---|---|---|---|
| Finds the problems for you | – (you write the regex) | shows counts only | aliases only | **duplicates, broken refs, unresolved pages, unlinked mentions, empty and oversized pages** |
| Fix with a preview | replace all | – | one link at a time | **word-level diff before anything is written** |
| Undo | only right after the operation | – | – | **change log of up to 20 fixes, across reloads** |
| Stops new mess | – | – | – | **spelling guard when a variant page is created** |
| Where you see it | a panel | inline counts | below the page | **chips under the page title, a review queue, a full report** |

- **Problems where you write.** Open a page and Graph Doctor tells you under its title: another spelling of this page exists, this page uses a variant spelling, a block reference here points at a deleted block, a title is mentioned elsewhere without a link. Click a chip to preview the fix.
- **A review queue for the rest.** One problem at a time, with the exact change shown: **A** apply, **S** skip, **I** ignore from now on, **J / K** move. A weekly clean-up takes a minute.
- **Spelling guard.** Create `[[customer Interviews]]` when `[[Customer Interview]]` already exists and a toast offers to use the established page — before the variant spreads.
- **A health score you can trust.** 0–100, counting only certain problems; things that may be intentional (empty index pages, isolated pages) are listed for review and never lower the score. The header shows an 8-week trend and what you fixed this week.
- **Understands Roam.** Rewrites every reference form (`[[link]]`, `#tag`, `#[[tag]]`, `[alias]([[page]])`, `attribute::`), never touches code, and skips Roam's own pages, attribute names, tag-only categories, `roam/*` and (optionally) daily notes.
- **Native and fast.** Top-bar button with a badge, page context menu, light and dark themes that follow Roam (including Roam Studio and other themes), English and 简体中文. 100,000 blocks are analysed in about a third of a second.

## Install

1. In Roam, open **Roam Depot** from the left sidebar.
2. Search for **Roam Suite: Graph Doctor** and click **Install**.
3. Click the pulse icon in the top bar — or, in Graph Doctor, open the **⋯** menu and choose **Try with a sample page**.

## Using it

### Fix it where you see it

![Page chips](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/chips.gif)

Graph Doctor scans quietly once the graph opens. Pages with problems then show chips under their title. Click one, review the preview, **Apply**.

### Review queue

![Review queue](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/queue.gif)

Click **Review N one by one**. Each card shows its change as a diff. Keys: **A** apply · **S** skip · **I** ignore · **O** open in the sidebar · **J / K** next / previous · **Esc** back. The command palette entry *Graph Doctor: Keyboard shortcuts* lists them.

### Spelling guard

![Spelling guard](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/guard.gif)

When you link or open a new page that differs from an existing one only by case, spacing or a plural ending, a toast offers **Use the established page**. It previews the change, then re-points the reference and removes the new empty page; the change log can undo it.

### More

- **Problems** — grouped into *Needs fixing* (counted in the score) and *Worth a look* (not scored). Rows show blocks as readable text, never raw `((uid))` markup; hover a row for **Fix** and **Ignore**.
- **Tags** — every `#tag` with the number of blocks that use it, and **Use #design** where a tag is a spelling variant.
- **Change log** — undo any of your last fixes (up to 20, fewer when they were very large); blocks edited since are left alone and stay in the log.
- **⋯ menu** — copy a Markdown report, download a JSON report, try the sample page.
- **Settings** — spelling guard, scan once when the graph opens (off by default above 5,000 pages), ignore daily notes, list isolated pages, list empty unreferenced pages (deletable), pages to ignore (`roam/*` always), restore ignored items, remove sample pages.

## What it writes

Nothing until you click **Apply** (or press **A** in the queue). Right before a change is written, the block is compared with the preview; if it changed in the meantime it is left alone and you are told. A page is deleted only while it is empty and nothing references it; when a merged spelling has content of its own, the preview says that it stays. Each applied fix is recorded in the extension's settings — block UIDs with their old and new text — so it can be undone. The scan itself is read-only, and nothing leaves your browser.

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
