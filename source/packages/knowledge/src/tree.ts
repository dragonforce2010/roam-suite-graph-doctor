import type { GraphBlock, GraphPage } from '../../core/src/types.ts';
export interface OutlineNode { uid: string; text: string; children: OutlineNode[] }
export interface Outline { uid: string; title: string; children: OutlineNode[]; blocks: Map<string, GraphBlock>; pageUids: Map<string, string> }

/** Rebuild hierarchy from direct parents, never from unordered :block/parents. */
export function buildOutline(source: GraphPage | GraphBlock, blocks: GraphBlock[], pages: GraphPage[] = []): Outline {
  const lookup = new Map<string, GraphBlock>();
  const visit = (block: GraphBlock) => {
    const existing = lookup.get(block.uid);
    lookup.set(block.uid, { ...existing, ...block, children: block.children ?? existing?.children });
    for (const child of block.children ?? []) visit({ ...child, parentUid: child.parentUid ?? block.uid });
  };
  // Flat allBlocks rows contain the complete text; shallow children only supply hierarchy.
  for (const block of blocks) visit(block);
  for (const block of blocks) lookup.set(block.uid, { ...lookup.get(block.uid), ...block });
  if ('text' in source) visit(source);
  const children = new Map<string, GraphBlock[]>();
  for (const block of lookup.values()) {
    const parent = block.parentUid ?? (block.pageUid && !(block.parents?.some(uid => lookup.has(uid))) ? block.pageUid : undefined);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), block]);
  }
  const make = (block: GraphBlock, seen: Set<string>): OutlineNode => ({
    uid: block.uid, text: block.text,
    children: seen.has(block.uid) ? [] : (children.get(block.uid) ?? []).sort(orderBlocks).map(child => make(child, new Set([...seen, block.uid]))),
  });
  const roots = 'title' in source
    ? (children.get(source.uid) ?? []).sort(orderBlocks).map(block => make(block, new Set()))
    : [make(lookup.get(source.uid) ?? source, new Set())];
  const pageUids = new Map(pages.map(page => [page.title, page.uid]));
  for (const block of blocks) if (block.pageTitle && block.pageUid) pageUids.set(block.pageTitle, block.pageUid);
  if ('title' in source) pageUids.set(source.title, source.uid);
  return { uid: source.uid, title: 'title' in source ? source.title : source.text.split('\n')[0].slice(0, 100), children: roots, blocks: lookup, pageUids };
}

export function orderBlocks(a: GraphBlock, b: GraphBlock): number { return (a.order ?? 0) - (b.order ?? 0) || a.uid.localeCompare(b.uid); }
export function flattenOutline(nodes: OutlineNode[]): OutlineNode[] { return nodes.flatMap(node => [node, ...flattenOutline(node.children)]); }
