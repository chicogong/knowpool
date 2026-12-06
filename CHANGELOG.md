# 变更记录 · Changelog

日期使用上海时间。GitHub 预发布和 npm 上架各自标注。Dates use Asia/Shanghai time. GitHub prereleases and npm publication are listed separately.

## 主分支 · Unreleased

- 团队搜索按批读取同一个已合并提交，按 ID 打开笔记时只读取目标文件。Team search reads Git blobs in batches, and single-note lookup reads only the requested note. [PR #5](https://github.com/chicogong/knowpool/pull/5) · [Benchmark](https://github.com/chicogong/knowpool/blob/main/docs/ROADMAP.md#2026-12-06-的读取与恢复实测)
- 新增来源版本、逐条结论和证据关系的设计提案。The proposed knowledge model describes per-origin source versions, claims and citations. [Model and migration design](https://github.com/chicogong/knowpool/blob/main/docs/KNOWLEDGE-MODEL.md)
- 首页提供中英文介绍、安装示例、项目图标和归档审阅流程。The repository has Chinese and English guides, a project mark, and an illustrated workflow. [简体中文](README.md) · [English](README.en.md)

## 0.1.0-alpha.2

**2026-12-03 GitHub · 2026-12-06 npm `alpha`**

- 修复在旧贡献分支读取团队引用、相对路径克隆和长中文文件名导出时的问题。Fixed citation readback from older contribution branches, relative clone paths and exports with long filenames. [Fixes and tests](https://github.com/chicogong/knowpool/pull/4)
- 补全首次使用说明，整理七张架构图、可编辑图源和离线图册。Added the release quickstart, seven architecture diagrams and an offline atlas. [Quickstart](https://github.com/chicogong/knowpool/pull/2) · [Architecture atlas](https://github.com/chicogong/knowpool/pull/3)
- 公开 npm 包与 GitHub 附件逐字节相同。The public npm tarball matches the GitHub release asset byte for byte. [npm](https://www.npmjs.com/package/knowpool/v/0.1.0-alpha.2) · [Release](https://github.com/chicogong/knowpool/releases/tag/v0.1.0-alpha.2) · [Diff from alpha.1](https://github.com/chicogong/knowpool/compare/v0.1.0-alpha.1...v0.1.0-alpha.2)

## 0.1.0-alpha.1

**2026-12-03 GitHub**

- 首个 GitHub 预发布，包含 CLI、Agent Skill、带引草稿、可读导出、原件回读校验与团队 PR 流程。The first GitHub prerelease shipped the CLI, project Skill, cited drafts, portable exports, verified object transfers and the team PR workflow. [PR #1](https://github.com/chicogong/knowpool/pull/1) · [Release](https://github.com/chicogong/knowpool/releases/tag/v0.1.0-alpha.1)

[主分支提交 · Main commits](https://github.com/chicogong/knowpool/commits/main/) · [alpha.2 之后的改动 · Changes since alpha.2](https://github.com/chicogong/knowpool/compare/v0.1.0-alpha.2...main)
