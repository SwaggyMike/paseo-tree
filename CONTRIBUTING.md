# Development

Use Node 24 and a Chromium browser. Run from the repository root.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run bundle-check
BROWSER=/usr/bin/chromium npm run browser
```

The browser suite uses the SDK state hooks and substitute host controls. Also check the real Paseo UI in light and dark, on desktop and touch, with disposable workspaces. Verify the chat ID, provider session, history, destination, undo and empty journal before and after a move. Never use a personal chat for a failure test.

The client registers a sidebar, settings screen, command and timeline notice. The server owns renames and journaled moves. The internal daemon connection is isolated in `server/daemon.ts`. Recheck archive receipts, provider handles, queue semantics, timeouts and recovery against the installed server before extending the exact version check in `server/transfer.ts`.

For titles, use disposable conversations and synthetic prompts. Check that the first request includes just the initial message, uses the selected model and has no tools. Change topics and verify the title stays put. Check Cancel, confirmation, a concurrent rename from a second client and provider failure. Recheck Codex text streaming and CLI restrictions before adding models or upgrading providers. Never include authentication files or captured chat text in fixtures.

## Installer check

With Paseo CLI 0.22.0 on your PATH, run `BROWSER=/usr/bin/chromium npm run test:install` on Linux. This uses the committed HEAD, a local Git fixture and a disposable loopback daemon. It exercises installation without development dependencies, update, reload, sidebar selection and uninstall. The normal bundle check alone cannot detect Paseo's validation of type imports.

## Release checks

Test a clean install, update and removal on a disposable host. Check the published archive and sample images for private data. Preserve the MIT license and third-party notices.
