---
status: accepted
---

# 用零依赖 Node `zlib` + PAX/ustar 解压器替换内嵌 `node_modules/tar`

DSH 通过 `github:` 短地址安装 `planners-form` 时不运行 `npm install`，导致本仓库长期将第三方 `tar` 及其传递依赖共 249 个文件（约 3.1 MB）直接提交进 Git。该依赖不仅占去仓库绝大部分体积，且历史上多次曝出压缩包路径穿越与软链逃逸漏洞，需持续跟踪补丁。鉴于 `planners-form` 仅解压来自 GitHub `codeload`（标准 `git archive` 生成的 POSIX ustar + PAX `x`/`g` 扩展头）的 Skill 压缩包，我们决定彻底移除 `tar` 依赖与 Git 跟踪的 `node_modules/`，改为仓内自包含的零外部依赖 Node 原生 `zlib` + 严格 PAX/ustar 解压模块。

该解压器采用两阶段落盘前校验，结构上只接受普通文件与目录记录以及 PAX `x`/`g` 元数据头（支持 UTF-8 长中文路径与大文件尺寸）：遇结构性攻击或非法条目（符号链接、硬链接、设备节点/FIFO/未知类型、绝对路径、`..` 穿越、反斜杠、空字节以及解压总体积超过 400 MiB）一律在写入任何文件前硬拒绝；遇敏感仓库路径（`.git`、`.env`、`.venv`、`node_modules`、`*.pem`、`*.key`）则在写入任何字节前过滤跳过且不应用归档权限位（`noChmod`），并通过真实 `git archive` 压缩包双向对测与性质测试锁定正确性。

## Considered Options

- **保留完整 `node_modules/tar` 提交在 Git 中（否决）**：继续背负 3.1 MB / 249 个第三方文件体积与长期供应链 CVE 维护面。
- **手工裁剪 `node_modules/tar` 中的 CJS / `.d.ts` / source map（否决）**：任意一次本地 `npm install` 都会把裁剪掉的文件全部还原回来，属于脆弱的手工状态。

## Consequences

- `planners-form` 恢复彻底零生产依赖与零 Git 跟踪 `node_modules/`，仓库体积与 GitHub 拉取体积减少约 3 MB。
- 解压器仅承诺支持标准 POSIX ustar + PAX `x`/`g` 归档（覆盖 GitHub `codeload` 与 `git archive` 全部输出）；若未来需解压非标准 GNU/稀疏归档，须显式评估扩展或变更本决定。
