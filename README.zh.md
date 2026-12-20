# dsh-session-mention

[English](README.md)

点已完成回复下方、分支按钮左侧带引号的图标，在新对话中引用整个会话。
按住 ⌘（其他平台用 Ctrl）点击可在多个会话间收集引用，最后自行发送。
按住 ⌥（其他平台用 Alt）点击可在打开新对话的同时归档当前会话。

点已发送消息操作栏里的 ↙ 回到原会话。引用了多个会话时，可从列表选择。
发送后，原回复下方会显示「↗ 被引用于 · 新会话名」。
只有你能看到这个链接。点 ↗ 或标题打开新对话，有多个对话时可展开列表。

启用「查看归档会话」后，点 ↙ 和 ↗ 也能只读查看归档会话，归档状态保持不变。
停用查看插件，或失去读取历史、跟踪更新中的任一权限时，对应的归档链接会隐藏。

适用于 DeepSeek Harness 0.3.0 系列，从 rc.4 开始。
如果「会话模块化改良计划」中已有「引用到新对话」，直接启用该项即可。

单独安装时，从 **插件** > **添加插件** 选择已构建的插件目录。
归档和目录判断所需的代码已随插件打包。

从源码构建时，将 `@miorin/dsh-session-list` 放在相对于插件目录的 `../../packages/dsh-session-list`。
使用 Node.js 22.18 或更新版本和 pnpm，在插件目录依次执行以下命令。

```sh
pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile
pnpm install --frozen-lockfile
```

[使用方法与限制](docs/DETAIL.zh.md) · [项目文档](docs/README.md)
