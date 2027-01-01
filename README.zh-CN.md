# Roam Suite：图谱医生

**重复页面、断掉的链接、写错的页面名，每个图谱都会慢慢攒下一堆。图谱医生在页面标题下直接指出来，改之前先给你看差异，改完还能撤销。**

![Roam Suite：图谱医生](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/market.gif)

- 🩺 **替你找问题。** 标题下的小标签直接告诉你这一页哪里不对。
- 👀 **每处改动都先给你看。** 点「应用」之前什么都不写。
- ⚡ **一个键处理一个问题。** A 修复，S 跳过，每周清理很快就完。

![图谱医生](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/hero.webp)

**▶ 观看演示视频**（图谱医生从 0:07 开始）：[https://youtu.be/adLNlHr05ag?t=7](https://youtu.be/adLNlHr05ag?t=7)

[![Roam Suite 1.1 演示](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/video-thumbnail.webp)](https://youtu.be/adLNlHr05ag?t=7)

[English](https://github.com/dragonforce2010/roam-suite-graph-doctor/blob/main/README.md)

## 和同类插件比

| | Find & Replace | Page references counter | Alias Finder | **图谱医生** |
|---|---|---|---|---|
| 替你找出问题 | 否（要自己写正则） | 只显示计数 | 只管别名 | **重复写法、失效块引用、未找到的页面、未链接提及、空页和超大页面** |
| 修复前预览 | 直接全部替换 | 无 | 一次加一个链接 | **写入前逐词对比** |
| 撤销 | 只能在操作后立刻撤销 | 无 | 无 | **保留最多 20 次修复的记录，重载后仍可撤销** |
| 预防新问题 | 无 | 无 | 无 | **新建变体页面时立即提醒** |
| 在哪里看到 | 面板 | 引用旁的计数 | 页面底部 | **页面标题下的提示、逐条处理队列、完整报告** |

- **问题出现在你写字的地方。** 打开页面，标题下就会告诉你：这个页面另有写法、本页用了变体写法、本页有指向已删除块的引用、别处提到本页却没加链接。点一下提示就能预览修复。
- **其余问题用队列处理。** 一次一条，修改内容直接显示：**A** 应用，**S** 跳过，**I** 以后不再列出，**J / K** 移动。每周整理一分钟。
- **拼写守卫。** 已有 `[[Customer Interview]]` 时新建了 `[[customer Interviews]]`，会立刻提示改用已有页面，变体不会扩散。
- **可信的健康分。** 0–100，只计确定问题；可能是有意为之的（空的索引页、孤立页面）只列出供复查，不扣分。头部显示近 8 周趋势和本周修复数。
- **懂 Roam。** 改写所有引用形式（`[[链接]]`、`#标签`、`#[[标签]]`、`[别名]([[页面]])`、`属性::`），不碰代码；跳过 Roam 自带页面、属性名、只当标签用的分类、`roam/*`，可选跳过日记页。
- **原生、快速。** 顶栏按钮带角标、页面右键菜单，亮色暗色跟随 Roam（包括 Roam Studio 等主题），中英双语。10 万个块约 0.3 秒分析完。

## 安装

1. 在 Roam 左侧栏打开 **Roam Depot**。
2. 搜索 **Roam Suite: Graph Doctor**，点击 **Install**。
3. 点击顶栏的脉搏图标；或者在图谱医生的 **⋯** 菜单里选 **用示例页试试**。

## 使用

### 在看到问题的地方修复

![页面提示](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/chips.gif)

图谱打开后，图谱医生会在空闲时安静地扫描一次。有问题的页面标题下会出现提示。点一下，看预览，**应用**。

### 逐条处理

![逐条处理](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/queue.gif)

点击 **逐条处理 N**。每张卡片都显示修改前后的对比。按键：**A** 应用 · **S** 跳过 · **I** 忽略 · **O** 在侧栏查看 · **J / K** 下一条 / 上一条 · **Esc** 返回。命令面板里的“图谱医生：快捷键一览”可查看全部按键。

### 拼写守卫

![拼写守卫](https://raw.githubusercontent.com/dragonforce2010/roam-suite-graph-doctor/main/docs/media/guard.gif)

你链接或打开的新页面与已有页面只差大小写、空格或单复数时，会弹出提示 **改用已有页面**。先预览，确认后把引用指回已有页面，并删除新建的空页；可在修改记录里撤销。

### 其他

- **问题** — 分为“需要修复”（计分）和“建议复查”（不计分）。每行都显示可读文本，不会露出 `((uid))` 源码；悬停时出现“修复”和“忽略”。
- **标签** — 每个 `#标签` 被多少个块使用；是变体写法时提供“改为 #design”。
- **修改记录** — 撤销最近的任意一次修复（最多 20 次，内容特别大时更少）；之后又被编辑过的块保持不动，并留在记录里。
- **⋯ 菜单** — 复制 Markdown 报告、下载 JSON 报告、用示例页试试。
- **设置** — 拼写守卫、图谱打开后扫描一次（超过 5,000 页时默认关闭）、忽略日记页、列出孤立页面、列出空且无引用的页面（可删除）、要忽略的页面（`roam/*` 始终忽略）、恢复已忽略项、移除示例页。

## 它会写入什么

在你点击 **应用**（或在队列里按 **A**）之前，什么都不写。写入前会再把块和预览核对一遍，期间有变化的保持不动并告诉你。页面只有在没有内容、也没有任何引用时才会被删除；被合并的写法如果有自己的内容，预览会提示内容仍留在原页面。每次修复都记录在扩展设置里（块 UID 和修改前后的文字），所以能撤销。扫描本身只读，所有数据都不离开你的浏览器。

## 致谢

检测思路参考了 JUDESTRAHM 的 [logseq-link-health](https://github.com/JUDESTRAHM/logseq-link-health)（MIT，许可声明见 `licenses/`）。

**Roam Suite** 系列：[图谱医生](https://github.com/dragonforce2010/roam-suite-graph-doctor) · [活的脑图与 PDF](https://github.com/dragonforce2010/roam-suite-living-mindmap) · [听写笔记](https://github.com/dragonforce2010/roam-suite-listening-notes)

## 从源码构建

Roam Depot 会运行仓库根目录的 `build.sh`，从 `source/` 构建 `extension.js`（未压缩）。本地复现：

```bash
./build.sh
shasum -a 256 extension.js   # 与 build.json 中的 sha256 一致
```
