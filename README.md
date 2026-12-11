<p align="center">
  <img src="assets/icon.svg" width="80" alt="Planners Form" />
</p>

<h1 align="center">Planners Form</h1>

<p align="center"><strong>DSH 里的 Planners 套件管理器：按需一键装好策划、写作、分析、视觉画布与视频剪辑 Skill，不折腾环境与依赖。</strong></p>

**Planners Form** 是为 **DeepSeek Harness（DSH）**——DeepSeek 的本地 AI Agent 桌面与 Web 运行宿——打造的插件，也是整套 Planners 开源工作流的统一安装与更新入口。

只要把这一个仓库装进 DSH，你就可以在 **设置 → Planners Form** 里按手头工作勾选能力：公共审阅核心、事实核查底座与 Python 运行环境会自动配齐，日常直接在对话里调用对应 Skill 即可。

---

## 它能帮你装好哪些能力？

| 你想完成的工作 | Skill 调用名 | 简介 |
| --- | --- | --- |
| 讨论策略、组织方案主线 | `planners-proposal` | 消化 Brief 与调研资料，共创并审阅提案 Storyline |
| 展开逐页正文与素材配图 | `planners-bypage` | 把确认的主线写成带真实素材与来源台账的逐页正文 |
| 检索与维护个人方法库 | `planners-methods` | 将历史方案与实战复盘沉淀为可检索、可演进的个人 Markdown 方法库 |
| 制作商业视觉画布与 PPT | `planners-board` | 用可控 SVG、架构图与图表输出单页图及可编辑 PPTX/PDF |
| Markdown 人机协作改稿 | `planners-note` | 纯净无锚点所见即所得编辑器，支持红绿行内修订与淡黄存疑标记 |
| 中文长文三层校对 | `editor` | 红绿内联建议：点绿采纳、点红保留、未点一律保持原文（opt-in） |
| 分析访谈、评论与开放文本 | `planners-quali-box` | 社媒笔记、访谈与品牌文本的定性洞察与离线报告 |
| 分析表格与结构化数据 | `planners-quanti-box` | CSV/Excel/JSON 描述、分群、驱动、推断与咨询式报告 |
| 围绕材料做高摩擦研讨 | `sparkling` | 击穿隐性假设、追踪思维树演化，产出底层洞察 |
| 把事实讲成高引力叙事 | `storytelling` | 为提案、文章与脚本注入推进动量与认知节奏 |
| 撰写高密度幻灯片文案 | `slide-copy` | 商业 Deck 原生架构、标题链与页面文案规范 |
| 陌生领域术语快速上手 | `keywords` | 将专业领域的杠杆词做成可视化思维导图与一键调用词库 |
| 沉淀可复用 Agent Skill | `planning-before-create-skill` | 用 OKR、深模块 CLI 与确定性门禁构建可靠 Skill |
| 视频剪辑、字幕与成片审阅 | `video-craft` | 词级粗剪、双轨声景、动效与可播工程审阅面 |

> 公共底座模块（`planners-review-core` 审阅通信核心、`planners-fact-check` 事实核查门禁）会在安装相关 Skill 时自动准备；安装 `planners-board` 时也会自动配置包含 `python-pptx`、`lxml`、`Pillow`、`PyMuPDF` 和 Playwright Chromium 的独立 Python 虚拟环境。

---

## 装进 DSH（2 步完成）

### 1. 安装 Planners Form 插件

在 DSH 中打开 **插件 → 添加插件**，粘贴下面的仓库地址，点击 **安装**：

```text
https://github.com/thePlannerIvan/planners-form
```

> 安装框里填写上面的仓库地址即可。GitHub 的 Release 展示页不是安装地址。

### 2. 配套独立侧栏审阅插件 `dsh-review-dock`

[`dsh-review-dock`](https://github.com/thePlannerIvan/dsh-review-dock) 是 **独立的 DSH 右侧栏伴侣插件**（不再内嵌打包在 Planners Form 中），负责把各种 Skill 打开的审阅台、编辑器和视觉画布直接停靠在对话旁。

- **桌面端或支持插件管理的 DSH 宿主**：打开 **设置 → Planners Form**，如果检测到尚未安装审阅插件，直接点击工具栏中的 **安装 / 更新审阅插件** 即可自动完成安装。
- **DSH Web 端命令行**：也可以直接执行：

```bash
dsh plugin --profile web add github:thePlannerIvan/dsh-review-dock
# 重启 dsh web 后生效
```

*(即便未安装侧栏插件，或在 Codex / Claude Code 中单独使用这些 Skill，它们仍会通过 `planners-review-core` 自动退回本地浏览器打开相同页面。)*

---

## 回到对话，开始工作

在 **设置 → Planners Form** 勾选需要的 Skill 并点击 **安装所选 Skill** 后，回到对话直接调用即可。例如：

> 用 `planners-proposal` 和我讨论这份 Brief，先把方案方向和主线定下来。

> 用 `planners-bypage` 把刚才确认的主线展开成完整的逐页内容。

> 用 `planners-board` 把这份逐页正文做成视觉画布和可编辑 PPT，我会在视觉画布审阅面里直接改字和批注。

> 用 `planners-note` 打开这篇草稿，我们逐段改写。

> 用 `editor` 校对这篇公众号长文，错别字和存疑处用红绿内联标出来给我确认。

> 用 `video-craft` 剪这段口播，去掉重复和停顿，加上字幕，先给我审阅。

---

## 更新与排障

- **Skill 更新**：设置页每次安装或更新都直接解析上游 `main` 最新提交；检查更新只检查已安装项，单项失败不会阻断其他项，也不会被 GitHub REST API 限流打成整页报错。
- **插件自身更新**：设置页的「插件版本」行会显示当前版本、commit 与最新 Release。支持宿主插件管理服务时可点 **更新插件** 一键升级；不支持或使用本地开发路径安装时，点 **复制更新指令**，把内容发给你的 Agent 执行即可。
- **遇到故障**：点击 **复制修复指令给 Agent**，把生成的脱敏诊断快照直接发给你正在使用的 Agent（包含版本、profile、安装路径、日志与分场景修复步骤，不含令牌）。若仍无法解决或发现可优化之处，指令末尾附有发送诊断书到 `Lawyif@163.com` 的指引。

---

## 使用前提示

- 环境要求：Node.js ≥ 20；DSH `^0.2.0-rc.2`（`0.2.1-rc.1` 已实测）。
- 安装和下载上游 Skill 需要联网；首次使用 `video-craft` 时请按 [Video Craft 安装说明](https://github.com/thePlannerIvan/video-craft/blob/main/install.md) 配置音视频渲染依赖。
- 不会覆盖外部已有安装（`ownership=external` 的目录会原样保留）。

---

## 开源与作者

由 **阿祖不看 TVC / thePlannerIvan** 创建与维护，源码以 **AGPL-3.0-only** 开源。

[个人网站](https://demyth.info) · [许可证](LICENSE) · [作者与第三方声明](NOTICE) · [开发文档](DEVELOPMENT.md) · [兼容性记录](COMPATIBILITY.md) · [安全反馈](SECURITY.md) · 联系：`Lawyif@163.com`

---

## English Summary

**Planners Form** is an all-in-one skill and environment manager plugin for **DeepSeek Harness (DSH)** (DeepSeek's local AI agent desktop/web harness). Instead of hunting down repositories or configuring dependencies manually, add `https://github.com/thePlannerIvan/planners-form` in DSH, open **Settings → Planners Form**, and install only the workflow skills you need (`planners-proposal`, `planners-bypage`, `planners-methods`, `planners-board`, `planners-note`, `editor`, `planners-quali-box`, `planners-quanti-box`, `sparkling`, `storytelling`, `slide-copy`, `keywords`, `planning-before-create-skill`, and `video-craft`). Shared foundations (`planners-review-core`, `planners-fact-check`) and the Python/Playwright/PyMuPDF runtime for visual decks are provisioned automatically, while the companion sidebar host [`dsh-review-dock`](https://github.com/thePlannerIvan/dsh-review-dock) can be installed or updated in one click from the same settings panel or via `dsh plugin add`. Licensed under **AGPL-3.0-only**.
