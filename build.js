// Puts everything the app loads in `dist`. With `--watch`, does it again at each change.
import { cp } from "node:fs/promises";
import { watch } from "node:fs";
import { build, context } from "esbuild";

const logic = {
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
};
const panel = {
  entryPoints: { panel: "src/panel/panel.ts", style: "src/panel/style.css" },
  outdir: "dist/web",
  bundle: true,
  format: "esm",
  target: "es2022",
  loader: { ".woff2": "file", ".woff": "empty" },
  // The app gives pages its own copy of the SDK.
  alias: { "@bakingcore/sdk": "/sdk.js" },
  external: ["/sdk.js"],
};
/** The bar in the Analysis page of Replays, which imports it. */
const toolbar = {
  entryPoints: ["src/toolbar.ts"],
  outfile: "dist/web/toolbar.js",
  bundle: true,
  format: "esm",
  target: "es2022",
};
const copy = () => cp("web", "dist/web", { recursive: true });

await copy();
if (process.argv.includes("--watch")) {
  for (const options of [logic, panel, toolbar]) {
    await (await context({ ...options, logLevel: "info" })).watch();
  }
  watch("web", () => void copy().catch(console.error));
} else {
  await Promise.all([logic, panel, toolbar].map((options) => build(options)));
}
