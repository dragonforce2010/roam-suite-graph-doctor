# Roam graph health

Entrypoint: `src/index.ts`, extension ID `roam-graph-health`. This package is a
separate installable plugin. It bundles only the pure reference parser it uses
from the content package, not its UI or rendering dependencies.

The command **Graph health: read-only scan** checks missing block/page targets,
referenced empty pages and isolated candidates. Use exact-title/prefix ignore
rules, optional journal exclusion, a finding filter and source navigation.
Reports download locally as JSON. Empty and standalone pages are candidates,
not definite mistakes. The plugin never creates/deletes/merges graph data.

See the suite's `docs/acceptance/knowledge.md` for the independent-install and
read-only E2E checks that must still run before release.
