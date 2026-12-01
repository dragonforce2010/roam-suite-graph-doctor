import type { PluginContext } from '../../core/src/types.ts';
import { buildOutline, type Outline } from './tree.ts';

export async function loadOutline(ctx: PluginContext, requested: string): Promise<Outline> {
  const value = requested.trim().replace(/^\(\(|\)\)$/g, '').replace(/^\[\[|\]\]$/g, '');
  if (!value) throw new Error(ctx.t('请输入页面标题或块 UID。', 'Enter a page title or block UID.'));
  const [pages, blocks] = await Promise.all([ctx.roam.allPages(), ctx.roam.allBlocks()]);
  const page = pages.find(item => item.title === value) ?? pages.find(item => item.uid === value);
  const source = page ?? blocks.find(item => item.uid === value) ?? await ctx.roam.getBlock(value);
  if (!source) throw new Error(ctx.t('未找到页面或块。请检查标题大小写与访问权限。', 'Page or block not found. Check title case and access.'));
  return buildOutline(source, blocks, pages);
}
