# 1.1.3

- Fixed: a page title at the start of a longer attribute name (`Project Nimbus Status::`) was offered as a link, which would have changed the attribute.
- Fixed: tags are read as Roam reads them. `#node.js` is its own tag, so merging `node` no longer changes it.
- A merge writes tags with punctuation in brackets: `#[[Node.js]]`.
- SmartBlocks commands (`<%…%>`) are left alone when mentions are linked.
- The review queue opens faster in large graphs with many duplicate spellings.
- An undo that fails in the change log shows a message. What could not be undone stays in the log.

# 1.1.2

- Fixed: when one title contains another (`Project Nimbus`, `Project Nimbus Launch`), linking mentions garbled the text. Only the longest title is linked now.
- Fixed: mentions inside queries, `:q` and `:hiccup` blocks, nested components and some code were offered as links.
- Fixed: `((follow-up))`, `((2024-2025))` and other words or numbers in double parentheses counted as broken references.
- Removing a broken reference also removes the embed that held nothing else.
- A merge says when a spelling has content of its own, which stays on its page.
- Ignoring an item updates the list at once, without reading the graph again.
- The spelling guard looks at the blocks you edit and the page you have open instead of all page titles. Spellings created in other ways are found by the next scan.
- Fixed: an open shortcut sheet stayed on screen after unloading.

# 1.1.1

- Every fix is built from the graph as it is when you open it, and each block is compared with the preview right before it is written. Text that changed in the meantime is left alone and reported.
- The review queue recomputes each item, so a second fix on a block keeps the first. Items with many changes open the full preview before anything is written.
- A page is deleted only when it has no content and nothing references it at that moment. Spellings used inside other page titles, such as `[[[[Meeting]] notes]]`, stay.
- The spelling guard shows a preview before it changes anything.
- Remove sample pages asks first, and never touches a page that existed before the sample or that you use.
- Shortcuts such as ⌘A no longer apply a fix in the queue, and a held key applies nothing.
- Fixed: removing a broken reference changed the indentation of code in the same block; titles with `$` were garbled; words inside `$$math$$` were offered as links; `((important))` counted as a broken reference; titles that end in a space were not rewritten.
- Ignored pages are ignored completely: blocks on them are neither reported nor changed. `roam/*` is always ignored.
- The check after opening the graph is off by default in graphs with more than 5,000 pages.
- The change log is limited in size, and what a partial undo could not restore stays in it.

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
