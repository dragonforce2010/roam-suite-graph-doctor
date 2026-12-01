// Reads the graph with three targeted Datalog queries (titles, block strings, reference counts).
import type { GraphBlock, GraphPage } from '../../core/src/types.ts';

export interface GraphData { pages: GraphPage[]; blocks: GraphBlock[]; refCount: Map<string, number>; loadedMs: number }

const q = async (api: any, query: string): Promise<any[][]> => (api.data?.async?.q ? await api.data.async.q(query) : api.q(query));

export async function loadGraph(api: any): Promise<GraphData> {
  const started = performance.now();
  const [pageRows, blockRows, refRows] = await Promise.all([
    q(api, '[:find ?uid ?title :where [?p :node/title ?title] [?p :block/uid ?uid]]'),
    q(api, '[:find ?uid ?s ?puid :where [?b :block/string ?s] [?b :block/uid ?uid] [?b :block/page ?p] [?p :block/uid ?puid]]'),
    q(api, '[:find ?puid (count ?b) :where [?b :block/refs ?p] [?p :node/title] [?p :block/uid ?puid]]'),
  ]);
  const pages = pageRows.map(([uid, title]) => ({ uid, title }));
  const titles = new Map(pages.map(p => [p.uid, p.title]));
  const blocks = blockRows.map(([uid, text, pageUid]) => ({ uid, text, pageUid, pageTitle: titles.get(pageUid) }));
  return { pages, blocks, refCount: new Map(refRows.map(([uid, n]) => [uid, n])), loadedMs: Math.round(performance.now() - started) };
}
