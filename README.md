# Workspace Tree for Paseo

Browse projects, workspaces and chats in one collapsible sidebar. Pin a workspace, start a chat from a saved profile, and personalize rows with icons and colors.

<img src="docs/workspace-tree.png" width="319" alt="Workspace Tree with a pinned Website workspace and custom icons for chats and notes">

## Public beta

Tested with Paseo 0.22.0 on a Linux daemon. Cross-workspace moves require that exact version.

> [!WARNING]
> Moving a chat archives and reimports its session. Wait for the move or Undo to finish before sending messages from any device. Paseo can silently lose a queued message during this interval. [Read the move limits](docs/GUIDE.md#move-a-chat).

AI naming is optional. Codex, Claude Code and Pi use the host's existing account. Codex support is experimental and includes custom Responses providers. For Antigravity chats, choose a supported title model or rename manually. [How chat excerpts are used](docs/GUIDE.md#chat-titles).

## Install

1. In Paseo, enable plugins for your host under **Settings > Plugins**. Plugins run trusted code on the daemon and in the app. Review the source before installing.
2. On the daemon host, install from GitHub and check the plugin status.

   ```sh
   paseo plugin install git:SwaggyMike/paseo-tree
   paseo plugin ls paseo-tree
   ```

3. Check that the plugin is running, then allow Workspace Tree in the app. Choose **Settings > Sidebar > Default view > Workspace Tree** or run **Toggle Workspace Tree** in Command Center.

For a local install, extract the source archive on the daemon host, open its root and run `paseo plugin install "$PWD"`. Keep the folder in place. No npm install is needed.

If the plugin is already configured, check the plugin switch and the listed source path. After updating the files at that path, run `paseo plugin reload paseo-tree`.

## Start here

- Select a project or workspace to expand it. Use the folder with a plus beside a project to create a workspace. Use the speech bubble with a plus beside a workspace to start a chat there.
- Right-click a row or open its three-dot menu. On a phone, tap the dots or long-press. You can also swipe right on a chat, tap the archive icon and confirm. Swipe left on that row to dismiss the icon. Choose **Icon and color** to customize a row. The gear opens device settings and provider defaults.
- Use **Move to workspace…** or drag a chat to another workspace in the same directory. The first move on each device asks for permission. A move changes where the chat lives across devices.
- Turn on **Show files and terminals in sidebar** to group open files below the chats. **Close file** closes a tab on this device. Repos panels stay outside the chat list. [File actions](docs/GUIDE.md#file-actions).
- Expand a chat to see its subagents. Select one to open its panel or use its menu to archive a finished subagent.
- **Name new chats with AI** uses the first message. Keep the chat’s model or choose a primary title model. An optional fallback can receive the same excerpts for unsupported chats or recognized usage limits. **Rename with AI** lets you review a suggestion before saving. [Supported models, costs and privacy](docs/GUIDE.md#chat-titles).
- Use the gear and choose **Use default sidebar** to switch back.

## Update or remove

If you used 0.9.6, [check all devices for shortcuts before upgrading](docs/GUIDE.md#upgrade-and-rollback). Check for unfinished moves first. For a Git installation, review the proposed revision with `paseo plugin update paseo-tree`. For a local checkout, update the source and run `paseo plugin reload paseo-tree`. Verify with `paseo plugin ls paseo-tree`.

To uninstall, switch to the default sidebar on each device, then run `paseo plugin remove paseo-tree`. This removes the plugin configuration. Device preferences and host data can remain. Completed moves, renames and pins stay in Paseo. Keep recovery files until every move is accounted for.

## Feedback

[Report a beta issue](https://github.com/SwaggyMike/paseo-tree/issues) with your Paseo version, device and steps to reproduce it. Remove private chats, credentials, paths and host details from examples and screenshots.

[User guide](docs/GUIDE.md) · [Development and release checks](CONTRIBUTING.md) · [MIT license](LICENSE)

Inspired in part by [Tree Sidebar](https://github.com/NightWatcher314/paseo-tree-sidebar). See [third-party notices](THIRD-PARTY-NOTICES.md).
