# 1.0.0

First release.

- Health score (0–100) counting only certain problems: broken block references, unresolved pages, duplicate spellings.
- Duplicate spellings: merge re-points every link, tag, alias and attribute, then removes the emptied pages.
- Broken block references: remove in bulk.
- Tag inventory with spelling-variant hints.
- Every fix is previewed as a word-level diff, logged and undoable (pages come back with their original UID).
- Top-bar button with a badge, page context menu, daily background check, settings for ignored pages.
