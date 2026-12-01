# Roam content tools

Entrypoint: `src/index.ts`, extension ID `roam-knowledge`.

Command palette:

- **Mindmap: open page or block** — enter a page title or block UID. Fold/zoom,
  focus a subtree, navigate source arrows and export the current view as SVG.
- **Tags: browse and count** — count literal hashtags, search and navigate.
- **Table: edit Markdown or native table** — load a block UID. Supports grid
  editing and TSV/HTML paste, preserves unrelated Markdown, and previews native
  deletions before applying them. Native branching paths are refused.
- **Export: configurable PDF** — preview a page/block and create an actual PDF.
  CJK/math use browser fonts; body is rasterized, hyperlinks are annotations.

All controls provide Chinese/English through the shared runtime. Scanning and
previews are read-only. Saving a table is an explicit graph write. Settings are
extension-scoped. Panel closure/unload releases listeners and font resources.

See `docs/upstreams/knowledge.md` and `docs/acceptance/knowledge.md` in the suite
for source provenance, limitations and required real-browser acceptance.
