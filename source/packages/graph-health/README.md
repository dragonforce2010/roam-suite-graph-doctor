# Roam Suite: Graph Health

**A read-only check-up for your [Roam Research](https://roamresearch.com) graph: broken block references, links to pages that no longer exist, and empty pages that other notes still point to. Ported from a Logseq plugin.**

![Graph Health: findings after a scan](docs/media/hero.webp)

**▶ Watch the 2:40 walkthrough on YouTube** (this extension starts at 1:55): [https://youtu.be/ux15_PK0hUc?t=115](https://youtu.be/ux15_PK0hUc?t=115)

[![Roam Suite walkthrough video](docs/media/video-thumbnail.webp)](https://youtu.be/ux15_PK0hUc?t=115)

[简体中文说明](README.zh-CN.md)

## Why

- **Find what silently broke.** `((block refs))` whose block was deleted, references to missing pages, and pages that are referenced but have no content.
- **Never touches your graph.** It reads, reports and links you to the source. It does not create, delete or merge anything — you decide what to fix.
- **Understands Roam.** Code blocks and inline code are ignored, pages used only as `#tags` (labels are meant to be empty), attribute pages (`Status::`) and Roam's own pages (`TODO`, `DONE`, `embed`, `query`, …) are never reported, and journals can be skipped.
- **Shareable report.** Download the findings as JSON.
- **English and 简体中文** interface.

## Install

1. In Roam, open **Roam Depot** from the left sidebar.
2. Search for **Roam Suite: Graph Health** and click **Install**.
3. Press `Cmd/Ctrl + P` and run **[Roam Suite] Graph health: read-only scan**.

## Using it

![Scan, filter and open a finding](docs/media/scan.gif)

1. Open **[Roam Suite] Graph health: read-only scan**.
2. Optional: list pages to skip in **Ignore pages**, one per line — an exact title, or a prefix ending in `*` (e.g. `Archive/*`). Tick **Ignore daily notes** to skip journals, or **Include isolated candidates** to also list pages with no links at all.
3. Click **Start scan**. Large graphs show progress; **Cancel** stops at any time.
4. Use **Finding type** to filter. Each finding explains itself and links to the block or page that needs attention.
5. **Download JSON report** saves the list.

| Finding | Meaning |
| --- | --- |
| Invalid block references | A `((uid))` points to a block that no longer exists (or you cannot see) |
| Unresolved pages | A reference points to a title that has no page |
| Referenced empty pages | A page others `[[link]]` to has no non-empty blocks — maybe an intentional index |
| Isolated candidates | A page with no links in or out — not wrong, just worth a look |

## What it writes

Nothing. The report is a download; settings (ignore rules) live in the extension's own settings.

## Credits

Adapted from [logseq-link-health](https://github.com/JUDESTRAHM/logseq-link-health) by JUDESTRAHM (MIT, notice in `licenses/`). Ideas from [logseq-graph-analysis](https://github.com/trashhalo/logseq-graph-analysis) and [logseq-plugin-orphan-cleaner](https://github.com/geirsagberg/logseq-plugin-orphan-cleaner) informed the design; no code from them is used.

Part of **Roam Suite**: [Navigation](https://github.com/dragonforce2010/roam-suite-navigation) · [Knowledge](https://github.com/dragonforce2010/roam-suite-knowledge) · [Tasks](https://github.com/dragonforce2010/roam-suite-tasks) · [Metrics](https://github.com/dragonforce2010/roam-suite-metrics) · [Graph Health](https://github.com/dragonforce2010/roam-suite-graph-health) · [Audio](https://github.com/dragonforce2010/roam-suite-audio)
