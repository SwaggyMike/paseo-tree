// Both halves must bundle with only the modules Paseo provides to a plugin.
import { build } from "esbuild";

const shared = ["zod", "@getpaseo/plugin", "@getpaseo/plugin/*"];
const options = { bundle: true, write: false, format: "esm" };
await Promise.all([
  build({
    ...options,
    entryPoints: ["index.client.tsx"],
    jsx: "automatic",
    external: ["react", "react-dom", "react-native", ...shared],
  }),
  build({
    ...options,
    entryPoints: ["index.server.ts"],
    platform: "node",
    external: shared,
  }),
]);
