# dsh-session-mention

[简体中文](README.zh.md)

Click the branch with quotation marks beside Fork under a completed reply to reference the whole session in a new chat.
⌘-click on Mac or Ctrl-click elsewhere to collect several sessions in one draft.
⌥-click on Mac or Alt-click elsewhere to open the new chat and archive the current session.
You decide when to send it.

Click ↙ in the sent message’s toolbar to return to the original chat or choose from several sources.
After you send the reference, the new chat’s title appears under the original reply.
Only you can see this link. Click ↗ or the title to open the chat.
If several chats are linked, expand the list to see them all.

Enable **View archived chats** to open archived chats read-only with ↙ and ↗.
They stay archived. These links disappear if the viewer is off or you lose permission
to read the history or follow updates.

For DeepSeek Harness 0.3.0 starting with rc.4.
Enable **Reference in new chat** in the Session Modular Improvement Plan if your bundle includes it.
You only need one copy.

For a standalone installation, select the built plugin directory in **Plugins** > **Add plugin**.
The build includes the archive and catalog helpers it needs.

To build from source, keep `@miorin/dsh-session-list` at `../../packages/dsh-session-list` relative to this plugin.
Run these commands in the plugin directory with Node.js 22.18 or newer and pnpm.

```sh
pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile
pnpm install --frozen-lockfile
```

[Usage and limits](docs/DETAIL.en.md) · [Project documentation](docs/README.md)
