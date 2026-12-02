# 1.1.0

- Page chips: problems on a page show under its title — another spelling exists, the page uses a variant, broken block references, unlinked mentions — each fixable in place with a preview.
- Review queue: one fix at a time with its diff; A apply, S skip, I ignore, O open, J/K move.
- Spelling guard: a toast offers the established page when a new page differs only by case, spacing or plural.
- New findings: unlinked mentions of titles and aliases (linked as aliases when the case differs), oversized pages, empty unreferenced pages (opt-in, deletable).
- Score ring with an 8-week trend and "fixed this week"; problems grouped into Needs fixing and Worth a look; clean sections collapse to one line.
- Rows show readable text instead of raw ((uid)) markup; hover actions Fix and Ignore; ignored items can be restored.
- Markdown and JSON reports; a sample page to try it; keyboard shortcut sheet.
- Look: new design tokens shared across the suite, colours that follow Roam's theme, dark-safe controls.
- Fixes (seen in Roam): "1 references"; bracketed titles in snippets; noisy mentions from attribute names, tag-only pages and namespace fragments.

# 1.0.0

First release.

- Health score (0–100) counting only certain problems: broken block references, unresolved pages, duplicate spellings.
- Duplicate spellings: merge re-points every link, tag, alias and attribute, then removes the emptied pages.
- Broken block references: remove in bulk.
- Tag inventory with spelling-variant hints.
- Every fix is previewed as a word-level diff, logged and undoable (pages come back with their original UID).
- Top-bar button with a badge, page context menu, daily background check, settings for ignored pages.
