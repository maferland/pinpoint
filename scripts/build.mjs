#!/usr/bin/env bun
import { execFileSync, execSync } from "child_process";
import { checkoutRevision } from "../src/installed-revision.ts";
import { mkdirSync, renameSync, rmSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: root, stdio: "inherit" });
}

// An unstamped build can run reviews, but cannot certify an installation as current.
const revision = checkoutRevision(root);

rmSync(join(root, "dist"), { recursive: true, force: true });
rmSync(join(root, "dist-share-view"), { recursive: true, force: true });

run("bunx tsc --noEmit");
run("bunx vite build");

renameSync(
  join(root, "dist", "src", "annotator.html"),
  join(root, "dist", "annotator.html")
);
rmSync(join(root, "dist", "src"), { recursive: true, force: true });

// The local CLI serves the annotator. Only the site build needs the shared viewer.
if (!process.argv.includes("--local-install")) {
  run("bunx vite build --config vite.share-view.config.ts");
  mkdirSync(join(root, "site", "s"), { recursive: true });
  renameSync(
    join(root, "dist-share-view", "src", "share-view.html"),
    join(root, "site", "s", "index.html")
  );
  rmSync(join(root, "dist-share-view"), { recursive: true, force: true });
}

execFileSync("bun", [
  "build", "src/cli.ts", "--outfile", "dist/cli.js", "--target", "node",
  "--banner", "#!/usr/bin/env node", "--define", `__BUILD_REVISION__=${JSON.stringify(revision)}`,
], { cwd: root, stdio: "inherit" });
