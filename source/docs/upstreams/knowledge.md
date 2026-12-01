# Content and graph-health upstream audit

Inspected on 2026-12-01. Repository heads below were read from fresh shallow
checkouts. A release label is not evidence of Roam compatibility; real Roam
acceptance is recorded separately in `docs/acceptance/knowledge.md`.

| Scope | Repository | Branch / fixed commit | License read | Actual source read and use |
| --- | --- | --- | --- | --- |
| A5 | https://github.com/vipzhicheng/logseq-plugin-mark-map | `master`, `ffdcfc58c89de6ab7d8fb342594ef44758cfb70c` (0.4.6) | MIT, copyright 鸿则 | `src/stores/markmap.ts`, `src/funcs.ts`, `CHANGELOG.md`; reference resolution, folding, subtree focus, source links and SVG export patterns. Roam implementation is new TypeScript, not the Vue/Logseq runtime. |
| A5 runtime | https://github.com/markmap/markmap | inspected `master` at `9fc5493cf7939e7f266fd26ef4e5d234c2557a6d`; used tag `v0.18.12` at `404c8a4decc2d712179b638a0f3cd6499cd64048` | MIT | `packages/markmap-lib/src/transform.ts`, parser and view APIs at the tag. Bundle `markmap-lib` and `markmap-view` 0.18.12. Main now uses a different package layout; the known published API is deliberately pinned. |
| A6 | https://github.com/gidongkwon/logseq-plugin-tags | `main`, `a705f791b809716e0cb5ea831870a3e204eb2d7d` (0.1.2) | MIT | `src/hooks/useTags.ts`, `src/utils.ts`; separate literal hashtags from ordinary page references. Preserve Roam title case instead of Logseq's lowercase normalization. |
| A7 | https://github.com/haydenull/logseq-plugin-markdown-table | `main`, `54b9f7e1e02a4fadcb7f0528f8abfbddc0576935` (1.9.0) | MIT | `src/utils/table.js`, `parseRawInputByMarkdownIt.js`, `src/pages/App.test.js`, examples, changelog. Keyboard/editing scenarios informed independent parsing and DOM grid. Do not import Slate or its replacement-table mutation approach. |
| A8 | https://github.com/sawhney17/logseq-pdf-export | `master`, `31c21613d6d8384e4da1445d54b73822fff642d2` (2.2.11) | MIT | `src/main.tsx`, `src/App3.tsx`, `src/finalDownloadScreen.tsx`; page/block export and layout choices. Original ultimately calls browser print; this implementation produces a PDF Blob with jsPDF. |
| B1 | https://github.com/JUDESTRAHM/logseq-link-health | `main`, `900061570017f5485bdd4dcf12aa0804e2a52a2c` (0.1.1) | MIT | `src/core.js`, `test/core.test.mjs`; code-aware references, inbound/outbound counting, exclusions and candidate classification. New Roam UID-aware scanner; no report written into the graph. |
| B1 reference | https://github.com/trashhalo/logseq-graph-analysis | `main`, `0309a3c9a69e6ad1869bfbd0ade371c15fd5a0a2` (0.12.0) | GPL-3.0 | `src/analysis.ts`, `src/graph.ts`, `src/main.ts`; graph relationships and filter concepts only. No code copied, no Graphology/Sigma dependency. Its analysis source itself credits another GPL implementation. |
| B1 reference | https://github.com/geirsagberg/logseq-plugin-orphan-cleaner | `main`, `246a4cdb9d57161978933768358fdbaa87c62bf2` (0.2.0) | No repository license found | `index.js`, `index.test.js`; reviewed empty-page/system-page edge cases only. No code copied and no deletion behavior ported. |

## Releases and issue evidence

- Markmap's [0.4.6 release](https://github.com/vipzhicheng/logseq-plugin-mark-map/releases/tag/v0.4.6) and changelog describe SVG compatibility. [Issue 93](https://github.com/vipzhicheng/logseq-plugin-mark-map/issues/93) reports page identifiers appearing instead of titles, and [issue 92](https://github.com/vipzhicheng/logseq-plugin-mark-map/issues/92) concerns a title ending in `#`. The port resolves titles explicitly and keeps one graph block per map node. No automated tests were present in this pinned plugin checkout.
- Tags is [archived](https://github.com/gidongkwon/logseq-plugin-tags) and its [0.1.2 release](https://github.com/gidongkwon/logseq-plugin-tags/releases/tag/v0.1.2) adds breadcrumbs. This is a semantic reference, not a claim of current upstream activity. No upstream tests were present in the pinned checkout.
- Table [1.9.0 release](https://github.com/haydenull/logseq-plugin-markdown-table/releases/tag/v1.9.0), source tests and changelog were read. [Issue 34](https://github.com/haydenull/logseq-plugin-markdown-table/issues/34) reports that deleting a row removes the whole table. [PR 36](https://github.com/haydenull/logseq-plugin-markdown-table/pull/36) reports dropped pasted text and multiline data. The port changes only the selected Markdown table, keeps ordinary multiline paste in one cell, parses quoted TSV separately and previews exact native deletions. PR 36 was open when inspected and was not assumed merged.
- PDF's [2.2.11 release](https://github.com/sawhney17/logseq-pdf-export/releases/tag/2.2.11) matches the pinned head. No automated tests were present in the checkout. Rendering is tested by the suite, with real PDF visual acceptance still mandatory.
- Link Health's [0.1.1 release](https://github.com/JUDESTRAHM/logseq-link-health/releases/tag/v0.1.1) addresses system/report pages influencing results. Its test file was read. This port is read-only and exports the report as a local JSON download, avoiding report self-references.
- Live GitHub API release/issue requests for some repositories failed with TLS/transport errors. Those failures do not establish absence of releases or issues; web release pages and checked-in sources were used where available. No license was inferred from a GitHub badge alone.

## Runtime libraries and redistribution

Direct runtime dependencies requested from the integration owner: `markmap-lib`
0.18.12, `markmap-view` 0.18.12, `katex` 0.19.1, `jspdf` 4.2.1,
`html2canvas` 1.4.1. These are MIT projects. KaTeX bundles font assets with its
distribution; preserve its included license/notice files. The final build owner
must retain dependency notices for the exact installed transitive versions.

Upstream plugin MIT license texts are retained under the corresponding package
`licenses/` directory. No GPL or unlicensed upstream code is copied into these
packages. HTML and KaTeX rendering are bundled locally; notebook content is not
used as executable HTML. The SVG exporter embeds referenced images with CORS
fetches and rejects a failed image, rather than producing a falsely complete
export.

## Intentional adaptation boundaries

- Roam reference identity uses exact titles and block UIDs. Logseq UUID-only and
  lowercase-page logic is not retained.
- A7 Markdown editing preserves all text outside the selected table. Native
  tables use a single path per row; cell text/UIDs are preserved and ordered
  moves are verified. Branching native paths are rejected. Copying a native
  table as Markdown is an export; it does not silently replace its source.
- A8 PDF body is rasterized at 2× resolution for local CJK/KaTeX compatibility.
  Link annotations remain clickable, but body text is not selectable/searchable.
  Local font files can be chosen explicitly. Image/CORS failure blocks export.
- B1 flags missing targets and review candidates, not a definitive correctness
  score. It never deletes, merges or writes report blocks.
