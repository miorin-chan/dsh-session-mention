# 项目文档

- [产品设计](../DESIGN.md)记录目标体验与成功标准。
- [项目约定](../AGENTS.local.md)记录开发与验证规则。

- [中文用法](DETAIL.zh.md)和[英文用法](DETAIL.en.md)与插件详情页共用，另有六种界面语言。

## 实现和升级检查

[按钮](../src/client/index.tsx) 注册在 `conversation.chat.assistant-actions`。
[草稿操作](../src/client/mention.ts) 通过 `openWorkspace` 的准备回调或 `connectWorkspace` 取得工作区空白会话。
后台追加时只在内存保留尚未打开的草稿，主视图接手后释放。
刷新页面或停用插件前需先打开草稿。

DSH 0.3.0-rc.4 的 `addReferences` 会在选区后插入。
先在文末执行一次带版本校验的空文本编辑，再由原生输入框处理分隔符和引用。
计算位置时每个引用、命令和摘录占一个字符。
摘录长度依赖当前输入实现可读的 `draftSnapshot.quotes`，升级时需复查。
位置越界时编辑器拒绝修改。

## 验证

运行 `npm test` 和 `npm run check`。
在一次性 DSH 环境用两个会话测试后台追加和普通跳转，新会话草稿预先选中一段文字。
检查引用顺序、去重、手动发送、窄屏显示和停用后原生 Fork 是否保留。
