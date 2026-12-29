# Workspace Tree guide

## Organize the sidebar

Select a project or workspace to expand or collapse it. The workspace count includes visible chat and tab entries, including folded children.

Select the folder with a plus beside a project to create a workspace, even if the project is empty. Creating a workspace at the project root changes no files and sends no prompt. Use **Set up a worktree instead** for Paseo's setup screen.

Open the workspace menu and choose **Open workspace** to navigate to its tabs. **Pin to top** uses Paseo's workspace pin. Pinned workspaces come first within their project. Drag rows on desktop or use **Move up** and **Move down**. Grouping a workspace under another project changes the sidebar, leaving its directory and Paseo project unchanged.

To start a chat in a specific workspace, select the speech bubble with a plus beside that workspace. Choose a saved profile with a model. If no profiles are available, choose **Open workspace** to start in Paseo, or configure a profile under **Settings > Agent profiles**.

The green **+** at the bottom of Paseo’s sidebar opens **New workspace**.

On desktop, Tab reaches the tree. Use arrows to navigate and expand, Enter to open, Shift+F10 for the menu, Shift+I for icons and Shift+M for a chat destination. Escape closes a dialog or menu. On phones, tap the dots or long-press a row.

To archive a chat on a phone, swipe right from the middle of its row, tap the amber archive icon on the left, then **Confirm archive**. To dismiss the icon, swipe left on that row, tap the row, or scroll. The three dots return when the icon closes. A left swipe on a normal row closes the sidebar.

## File actions

Right-click an open file in the sidebar, or tap its three dots on a phone. Choose **Close file** to close the tab on this device. The file stays on disk. Paseo prompts if the editor has unsaved changes.

**Copy path** copies the file path on the host. **Reveal in Explorer** opens the Files panel at that file.

## Appearance and read state

The gear and **Settings > Plugins > Workspace Tree** open the same settings. Changes save immediately on this device. Paseo's interface font and size apply.

**Show files and terminals in sidebar** starts off. Turn it on to see terminals and other open tabs. Closing Explorer removes its blank New tab from the sidebar and workspace count. Reopening Explorer restores the row if the tab is still there. Repos and Repo diff stay in their own panels, outside the chat list. A **Files** row below the chats shows how many files are open in that workspace. Expand it to select or reorder them. It starts collapsed, remembers your choice per workspace on this device and disappears when the last file closes. Use Explorer to browse the full directory or review changes.

Under **Icons and colors**, choose a provider used by a visible chat. In a row menu choose **Icon and color** for an individual override. Choose a symbol, color or both. Project colors accent the existing project icon. On web and desktop, **Upload image** accepts PNG, JPEG, WebP and SVG up to 5 MB. Only a 48 px PNG is saved locally. **Use default** clears a customization.

The spinning ring means running and the dashed ring means background work. Dots indicate permission needed, an error or an unread reply. When a row is folded it shows the most urgent hidden alert. Expand a parent to see child chats. Workspace Tree checks for provider subagents on its host when the sidebar connects, when you select a chat, every five seconds during active turns and again five seconds after a turn ends. Select a child to open its tab. Closing the tab leaves the child in the tree. Right-click a finished subagent and choose Archive to archive only that child across devices. Running subagents stay visible. They stay with their parent. **Mark as read** clears sidebar attention for a reply or error. It cannot dismiss a permission request.

**Rename** changes workspace names and this host's chat names across devices. Clear a workspace name to use Paseo's automatic name. Projects, other tabs and chats on secondary hosts use device labels. **Restore original name** clears an old device label. The dialog explains which name it changes.

Project order, workspace order and project assignments use host settings after the first change. Earlier device settings apply until then. Tab order, expansion, labels, icons, colors and file visibility stay local. On a revision conflict the plugin reloads and retries once. Simultaneous saves from different windows can still overwrite each other. The last save wins. **Retry** saves settings without moving chats again. **Discard** drops all unsaved device edits after confirmation.

## Chat titles

Turn on **Name new chats with AI** in the gear menu to name new chats on this host. It starts off on new installations. When upgrading from 0.9.6, automatic naming stays on if both AI naming switches were on. The old model selection is ignored.

**Primary model** defaults to **Chat’s own model**. Choose a specific model to use it for both automatic naming and manual suggestions across this host. The model answering the chat stays the same.

**Fallback model** starts at **None**. Choose a model to handle unsupported chats such as Antigravity when using the chat’s own model. If the primary reports a recognized usage limit, the fallback can receive the same excerpts for one more attempt. No second request follows a timeout, generic rate limit, authentication problem, provider outage or unusable title. A model cannot fall back to itself. Selecting your fallback as primary clears that fallback.

Automatic naming starts on the first turn. It sends up to 1,200 characters of the first user message. A later message never triggers another automatic request. Existing chats, imported sessions, explicitly named chats, background work, schedules and child chats are skipped. If the request fails, is interrupted or is overtaken by another turn, keep using the existing title.

When a conversation changes direction, choose **Rename with AI** from the chat menu. Review which account will be used, then choose **Suggest title** to send excerpts. Cancelling at this step sends nothing. This works even if automatic naming is off. One request includes the current title and excerpts of up to ten of your messages. It samples the first two, up to three from the middle and the latest five, with brief recent replies when available. The model weighs your requests most heavily and keeps a fitting title unless the conversation has moved on. Compare the current name with the suggestion, edit it if needed and choose **Rename** to apply it on all devices. **Cancel** leaves the title alone. To supply your own title without asking a model, use **Rename**.

Each request uses the host’s existing provider access and can count against its usage limits. The plugin sends text separately, with no tools, new Paseo workspace or message in the original chat. Check both destinations before enabling a fallback. A Pi model can send text through its configured service, including OpenRouter, and paid usage can apply. No other model is selected automatically.

Manual failures leave the original name in place and offer **Rename manually**. If an automatic model request fails, the host can send an AI naming notification, limited to one every five minutes. Unsupported chats without a configured destination are skipped quietly.

- Codex support is experimental. For supported GPT models the plugin reads the host's ChatGPT sign-in from `$CODEX_HOME/auth.json` (normally `~/.codex/auth.json`) and sends a text-only request directly to the ChatGPT Codex backend. This backend can change independently of Paseo. API-key-only setups are unsupported. The plugin reads the session without refreshing or storing credentials.
- If `model_provider` in the host's Codex `config.toml` selects a custom provider, title requests go to that provider's `base_url` using its Responses API. The plugin asks the installed `codex` command for the resolved settings and uses `env_key`, `experimental_bearer_token`, the `auth` command, `query_params`, `http_headers` and `env_http_headers`. Keys can come from the Paseo host's environment or `$CODEX_HOME/.env`. Environment variables set only for Codex inside Paseo's provider settings are not visible to the plugin. The ChatGPT sign-in is never sent to a custom provider.
- Gateway OAuth, AWS, providers that reuse the OpenAI sign-in, and `openai_base_url` or `chatgpt_base_url` overrides are unsupported. The error says which setting, variable or HTTP status stopped the request.
- Claude Code and Pi need their respective signed-in command-line tools on the daemon host. Title requests use a limited environment. Custom key, proxy and configuration variables may be unavailable. Windows hosts are unverified. Title requests disable tools, project context and session saving.
- For Antigravity and other unsupported providers, choose a supported primary or fallback above, or use **Rename**. Secondary hosts keep device labels.

## Move a chat

Reordering within a workspace is immediate. Moving between workspaces requires a connected Paseo 0.22.0 host. On unverified versions the move action is hidden.

On your first move per device, read the queue warning and choose **Allow and move** or **Cancel**. The same permission covers the menu, drag and drop, and Undo. To clear it, open the gear and choose **Ask next time** under **Chat moves allowed**.

Choose **Move to workspace…** or drag the chat onto a workspace or beside another chat. The destination must be on the plugin host, in the same directory, with both layouts available. **Undo move** is available for five seconds and performs another real move. The chat keeps its ID. All devices see the new workspace.

Only idle, read chats with a resumable session can move. Wait for runs, permissions, queues and background work to finish. Read any reply first. Child chats, parents with open children, scheduled chats, shared sessions and unavailable providers stay put. If the connection drops, check the chat's location before trying again.

Paseo 0.22.0 has no atomic move. Workspace Tree archives the chat and imports its session. **Do not send or queue messages from any device during a move.** A message accepted between the last check and archive can stop. The plugin checks recent history and warns when it detects an interruption. A queued message can disappear without a trace or warning. Check that any message sent during the move received an answer.

Desktop archive asks before stopping running work, discarding a queue or archiving a chat with a permission request or open children. Idle chats archive in one click. Touch and workspace archives always ask. Workspace Tree blocks workspace archive for pending moves and never moves chats as part of archive. Paseo's own controls can act independently.

## Recovery

The daemon writes a private record in `$PASEO_HOME/plugin-data/paseo-tree/moves` (normally under `~/.paseo`) before archiving. It records the host, chat, session, directory, workspaces and archive receipt. Confirmed operations can recover after a restart. Safe retries back off to once every ten minutes. A rejected import can restore the original chat.

If a move is unconfirmed, stop moving or archiving the affected chats and workspaces. Check both workspaces and Paseo's Archived list. Keep the journal private. Check the original chat ID, provider session, host and archive time against the record. A missing archive receipt, unexpected ID, unreadable file or conflicting session requires manual review. Never restore a later independent archive based on the old record. Resolve the ownership in Paseo and verify history before retiring a record. If uncertain, keep the file and ask the host administrator for help.

## Upgrade and rollback

1. On 0.9.6 check every app, browser profile and site address that used Workspace Tree, including offline devices. Back up device preferences, workspace layouts, host settings and the moves directory privately. On web the preferences key is `@paseo:plugin-device-settings:paseo-tree/tree` for the default installation ID.
2. Reconnect both workspaces. Use the old **Return to original workspace** action for shortcuts, or **Finish move** only if a real move is intended. Return file shortcuts to their original workspace. Verify original tabs are back from Explorer and copied panels have retired. Never close a native chat tab to clean up a copy. This can archive the chat.
3. Confirm the device's `links`, `moves` and `cleanup` lists are empty and there are no parked records. Wait for the host moves directory to clear. If a device is unavailable or anything is unresolved, defer the upgrade. The new version preserves pending records and pauses the tree on an affected device. Do not reset settings to bypass this check.
4. Save the previous revision, upgrade, then check the tree and settings on each device. The version 1 preferences envelope is retained. Check **Name new chats with AI** before starting a new conversation. Old title-helper workspaces are left untouched.
5. To roll back, first settle any moves. Old code cannot safely interpret the new journal. Restore the previous checkout and reload the plugin, or reinstall the previous Git revision with `--ref`. Check labels, icons, expansion and tab order. Old AI naming settings may reactivate on rollback. Restoring preferences cannot undo real chat moves.
