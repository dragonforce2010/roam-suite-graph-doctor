# Roam Suite: Graph Doctor（图谱医生）

**找出 [Roam Research](https://roamresearch.com) 图谱里悄悄坏掉的地方——重复写法、已删除的块引用、被链接的空页面——先预览再修复，随时一键撤销。**

![图谱医生](docs/media/hero.webp)

**▶ 在 YouTube 观看 1 分 28 秒演示视频**（本扩展从 0:07 开始）：[https://youtu.be/9U-l6uJ6n90?t=7](https://youtu.be/9U-l6uJ6n90?t=7)

[![Roam Suite 1.0 演示视频](docs/media/video-thumbnail.webp)](https://youtu.be/9U-l6uJ6n90?t=7)

[English](README.md)

## 亮点

- **能指导行动的健康分。** 0–100，只计确定问题：失效块引用、未找到的页面、重复写法。空页面和孤立页面列为“建议复查”，不扣分。
- **重复写法一键合并。** `Customer Interview`、`customer interviews`、`Customer interviews` 会把引用分散到三个页面。选定保留的写法后，所有 `[[链接]]`、`#标签`、`#[[标签]]`、别名和 `属性::` 都会改指向它，清空后的页面一并删除。
- **每次修复都先预览、可撤销。** 写入前逐块显示词级差异；修改记录保留最近 20 次，**撤销**会还原原文，删除的页面以原 UID 恢复。
- **懂 Roam。** 忽略代码、Roam 自带页面（`TODO`、`DONE`、`embed` 等）、属性页、只当 `#标签` 用的页面、`roam/*`，可选忽略日记页。
- **原生且快。** 从顶栏（带未处理问题数角标）或页面右键菜单打开，以 Roam 页面形式显示；10 万块约 0.3 秒分析完，页面不卡顿。
- **中英文界面。**

## 安装

1. 在 Roam 左侧栏打开 **Roam Depot**。
2. 搜索 **Roam Suite: Graph Doctor**，点击 **Install**。
3. 点击顶栏的脉搏图标。

## 使用

### 合并重复写法

![合并重复写法](docs/media/merge.gif)

1. 点击顶栏**脉搏图标**（或右键页面标题 → *Graph Doctor: 检查此页面*）。
2. 在**重复写法**里，每组列出各写法及使用次数，选择要保留的写法。
3. 点击**统一写法**，查看预览，点**应用**。
4. 想反悔？**修改记录 → 撤销**。

### 移除失效块引用

![移除失效块引用](docs/media/broken.gif)

指向已删除块的 `((引用))` 显示为空。**全部移除…** 会先预览再移除；也可以点击某条结果打开该块自行修改（Shift+点击在侧栏打开）。

### 标签

![标签清单](docs/media/tags.gif)

**标签**页列出每个 `#标签` 及使用它的块数；如果某个标签是另一个的写法变体，会提供 **改为 #design** 一键统一。

### 设置

*Settings → Roam Suite: Graph Doctor*：要忽略的页面（精确标题，或以 `*` 结尾的前缀；`roam/*` 始终忽略）、是否忽略日记页、是否列出孤立页面。顶栏角标每天在后台刷新一次。

## 写入了什么

在预览中点击**应用**之前不写入任何内容。每次修复（块 UID、原文与新文）记录在扩展自己的设置里，用于撤销。

## 致谢

检测思路改编自 JUDESTRAHM 的 [logseq-link-health](https://github.com/JUDESTRAHM/logseq-link-health)（MIT，声明见 `licenses/`）。

**Roam Suite** 系列：[Graph Doctor](https://github.com/dragonforce2010/roam-suite-graph-doctor) · [Living Mindmap & PDF](https://github.com/dragonforce2010/roam-suite-living-mindmap) · [Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes)

## 从源码构建

Roam Depot 会运行仓库根目录的 `build.sh`，从 `source/` 构建 `extension.js`（未压缩）。本地复现：

```bash
./build.sh
shasum -a 256 extension.js   # 与 build.json 中的 sha256 一致
```
