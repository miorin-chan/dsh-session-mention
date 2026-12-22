# dsh-session-mention

[简体中文](README.zh.md)

Under any completed reply, look for the branch with quotation marks just to the left of Fork.

- **Click** to append the session title to the new chat draft and open it.
- **⌘-click** on Mac or **Ctrl-click** elsewhere to stay here.
  A check mark briefly confirms the reference is in the draft.
- **⌥-click** on Mac or **Alt-click** elsewhere to open the new chat and archive the current session.

Repeat across chats in the same workspace to collect several sessions in one draft.
Finish with a regular click or open New Session. Each session appears once.
Existing text, attachments and references stay in place.
Open the draft before refreshing or closing the page.

Even on an earlier reply, the reference points to the entire session.
You can keep editing. DSH reads a limited snapshot only when you send the message.

Click ↙ in the sent message’s toolbar to return to the original chat or choose from several sources.
After you send the reference, the new chat’s title appears under the original reply.
Only you can see this link. Click ↗ or the title to open the chat.
If several chats are linked, expand the list to see them all.

Enable **View archived chats** to open archived chats read-only with ↙ and ↗.
They stay archived. These links disappear if the viewer is off or you lose permission
to read the history or follow updates.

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

[Project documentation](docs/README.md)
