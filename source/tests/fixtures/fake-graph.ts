// A small in-memory graph behind the parts of roamAlphaAPI that the write layer uses.
interface Node { uid: string; title?: string; string?: string; parent?: string; children: string[]; open?: boolean; heading?: number; time?: number }

export function fakeGraph(pages: Record<string, string[]>) {
  const nodes = new Map<string, Node>();
  let seq = 0;
  const uid = () => `u${String(++seq).padStart(8, '0')}`;
  const pageOf = (n: Node): Node => (n.parent ? pageOf(nodes.get(n.parent)!) : n);
  const refs = (n: Node, title: string) => n.string !== undefined && (n.string.includes(`[[${title}]]`) || new RegExp(`#${title.replace(/[^\w ]/g, '\\$&')}(?![\\w./:'-])`).test(n.string) || n.string.startsWith(`${title}::`));
  const entity = (n: Node, deep = true): any => ({
    ':block/uid': n.uid, ...(n.title !== undefined ? { ':node/title': n.title } : { ':block/string': n.string }), ':block/open': n.open ?? true, ...(n.heading ? { ':block/heading': n.heading } : {}),
    ...(n.time ? { ':create/time': n.time } : {}),
    ...(deep && n.string !== undefined ? { ':block/refs': [...nodes.values()].filter(p => p.title !== undefined && refs(n, p.title)).map(p => entity(p, false)) } : {}),
    ':block/order': n.parent ? nodes.get(n.parent)!.children.indexOf(n.uid) : 0,
    ':block/children': n.children.map(c => entity(nodes.get(c)!, deep)),
    ...(deep ? { ':block/page': { ':block/uid': pageOf(n).uid, ':node/title': pageOf(n).title }, ':block/_children': n.parent ? [{ ':block/uid': n.parent }] : [], ':block/_refs': n.title === undefined ? [] : [...nodes.values()].filter(x => refs(x, n.title!)).map(x => entity(x, false)).map(x => ({ ...x, ':block/page': { ':block/uid': pageOf(nodes.get(x[':block/uid'])!).uid, ':node/title': pageOf(nodes.get(x[':block/uid'])!).title } })) } : {}),
  });
  const byTitle = (title: string) => [...nodes.values()].find(n => n.title === title);
  const drop = (id: string) => { const n = nodes.get(id)!; n.children.forEach(drop); nodes.delete(id); };
  const need = (id: string) => { const n = nodes.get(id); if (!n) throw new Error(`no entity ${id}`); return n; };
  const block = {
    create: async ({ location, block: b }: any) => { const parent = need(location['parent-uid']); const id = b.uid ?? uid(); nodes.set(id, { uid: id, string: b.string, parent: parent.uid, children: [], open: b.open, heading: b.heading }); parent.children.splice(location.order === 'last' ? parent.children.length : location.order, 0, id); },
    update: async ({ block: b }: any) => { need(b.uid).string = b.string; },
    delete: async ({ block: b }: any) => { const n = need(b.uid); const p = nodes.get(n.parent!)!; p.children = p.children.filter(c => c !== n.uid); drop(n.uid); },
    move: async ({ location, block: b }: any) => { const n = need(b.uid); const old = nodes.get(n.parent!)!; old.children = old.children.filter(c => c !== n.uid); n.parent = location['parent-uid']; need(n.parent!).children.splice(location.order, 0, n.uid); },
  };
  const page = {
    create: async ({ page: p }: any) => { nodes.set(p.uid ?? uid(), { uid: p.uid, title: p.title, children: [] }); },
    update: async ({ page: p }: any) => { need(p.uid).title = p.title; },
    delete: async ({ page: p }: any) => { need(p.uid); drop(p.uid); },
  };
  const api = {
    pull: (_pattern: string, [key, value]: [string, string]) => { const n = key === ':node/title' ? byTitle(value) : nodes.get(value); return n ? entity(n) : null; },
    util: { generateUID: uid }, data: { block, page },
  };
  for (const [title, strings] of Object.entries(pages)) {
    const id = uid(); nodes.set(id, { uid: id, title, children: [] });
    for (const string of strings) { const b = uid(); nodes.set(b, { uid: b, string, parent: id, children: [] }); nodes.get(id)!.children.push(b); }
  }
  return {
    api, nodes,
    page: (title: string) => { const n = byTitle(title); return n && { uid: n.uid, title }; },
    /** Uid of the first block with this text. */
    find: (string: string) => [...nodes.values()].find(n => n.string === string)!.uid,
    text: (id: string) => nodes.get(id)?.string,
    blocks: () => [...nodes.values()].filter(n => n.string !== undefined).map(n => ({ uid: n.uid, text: n.string!, pageUid: pageOf(n).uid, pageTitle: pageOf(n).title })),
    dump: () => JSON.stringify([...nodes.values()].filter(n => n.title !== undefined).sort((a, b) => a.title!.localeCompare(b.title!)).map(n => [n.title, n.uid, n.children.map(c => entity(nodes.get(c)!, false))])),
  };
}
