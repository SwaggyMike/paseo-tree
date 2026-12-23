// Typecheck the adapter against the pinned host SDK during development.
// Paseo resolves even type-only imports in entry graphs on a clean install.
// At runtime daemon.ts loads this client from Paseo itself.
type PaseoDaemonClient =
  import("@getpaseo/client/internal/daemon-client").DaemonClient;
