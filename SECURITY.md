# 安全策略

## 支持范围

| 版本 | 是否支持 |
| --- | --- |
| `main` 分支 | ✅ 接受安全修复 |
| 历史 tag / fork | ❌ 请升级到最新版本 |

本项目为纯前端浏览器游戏，不含服务端、账号体系或用户数据库。摄像头画面只在浏览器本地处理，不上传。

## 报告漏洞

**不要公开提交 Issue。** 请通过 GitHub 的「Security → Report a vulnerability」私聊维护者，或邮件联系仓库所有者。报告请包含：

- 受影响的路径 / 文件与复现步骤
- 浏览器与系统版本
- 可能的影响范围
- 如已知，建议的修复方式

我们会在 3 个工作日内确认收到，并在确认漏洞后尽快发布修复。修复发布前请勿公开细节。

## 已知边界

- `npm run fetch:model` 会从 Google / jsDelivr 下载 MediaPipe 资产；请从可信网络执行并核对文件大小。
- 字体通过 Google Fonts CDN 加载；离线部署请删除 `src/style.css` 顶部的 `@import` 行。
- MediaPipe Tasks 可能上报性能 / 使用指标给 Google，正式商用需按适用法告知用户。
- `?autostart`、`?delegate`、`?worker`、`?renderer` 等 URL 参数是调试入口，不应在生产环境对不可信用户暴露。
