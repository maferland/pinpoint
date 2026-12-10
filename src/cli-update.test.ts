import { beforeAll, beforeEach, afterEach, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { version } from "../package.json";
import { CLI_PATH, ensureCliBuilt, spawnCli, TEST_PNG, waitForReady } from "./cli-test-harness.ts";

beforeAll(ensureCliBuilt);
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pinpoint-update-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

it("prints the installed build version", () => {
  expect(execFileSync("node", [CLI_PATH, "--version"], { encoding: "utf8" })).toBe(version + "\n");
});

it.each(["newer", "equal", "older", "prerelease", "draft", "malformed", "rate-limit", "offline", "slow"])(
  "runs the actual CLI session with a %s release lookup", async (scenario) => {
    const fixture = path.join(dir, "fetch.cjs");
    const calls = path.join(dir, "calls");
    const newer = "v99.0.0";
    const tag = scenario === "equal" ? version : scenario === "older" ? "v0.0.0" :
      scenario === "malformed" ? "v99.0.0-x" : newer;
    fs.writeFileSync(fixture, `
      global.fetch = async (url, init) => {
        require("node:fs").appendFileSync(${JSON.stringify(calls)}, JSON.stringify([url, init.method, init.body]) + "\\n");
        if (${scenario === "slow"}) {
          await new Promise(resolve => init.signal.addEventListener("abort", resolve));
          require("node:fs").writeFileSync(${JSON.stringify(path.join(dir, "timed-out"))}, "");
        }
        if (${scenario === "offline" || scenario === "slow"}) throw Error("offline");
        return Response.json({tag_name:${JSON.stringify(tag)}, draft:${scenario === "draft"}, prerelease:${scenario === "prerelease"}},
          {status:${scenario === "rate-limit" ? 429 : 200}});
      };`);
    const env = { NODE_OPTIONS: "--require=" + fixture, XDG_CACHE_HOME: dir, XDG_CONFIG_HOME: dir };
    for (const attempt of [0, 1]) {
      const cli = spawnCli(["demo"], env);
      try {
        const { port, reviewId } = await waitForReady(() => cli.stderr);
        if (attempt === 0) {
          for (let i = 0; i < 100 && !fs.existsSync(calls); i++) await Bun.sleep(10);
          expect(fs.existsSync(calls)).toBe(true);
          if (scenario === "slow") {
            const marker = path.join(dir, "timed-out");
            expect(fs.existsSync(marker)).toBe(false); // The review opened before the request finished.
            for (let i = 0; i < 300 && !fs.existsSync(marker); i++) await Bun.sleep(10);
            expect(fs.existsSync(marker)).toBe(true);
          }
          if (scenario === "newer") {
            for (let i = 0; i < 100 && !cli.stderr.includes("pinpoint update"); i++) await Bun.sleep(10);
          }
        }
        expect(cli.stdout).toBe("");
        await fetch(`http://localhost:${port}/api/review/${reviewId}/finalize`, { method: "POST" });
        expect(await cli.exited).toBe(0);
        expect(JSON.parse(cli.stdout).annotations).toBeArray();
        expect(cli.stderr.includes("pinpoint update")).toBe(scenario === "newer" && attempt === 0);
      } finally { cli.proc.kill(); }
    }
    expect(fs.readFileSync(calls, "utf8").trim()).toBe(JSON.stringify([
      "https://api.github.com/repos/maferland/pinpoint/releases/latest", null, null,
    ]));
  }
);

it("notifies a fast review using an older installed CLI without waiting for the notice", async () => {
  const image = path.join(dir, "sample.png");
  fs.writeFileSync(image, TEST_PNG);
  const fixture = path.join(dir, "latest.cjs");
  fs.writeFileSync(fixture, `global.fetch = async () => Response.json({
    tag_name: "v99.0.0", prerelease: false, draft: false
  });`);
  const cli = spawnCli(["review", image], {
    NODE_OPTIONS: "--require=" + fixture, XDG_CACHE_HOME: dir, XDG_CONFIG_HOME: dir,
  });
  try {
    const { port, reviewId } = await waitForReady(() => cli.stderr);
    await fetch(`http://localhost:${port}/api/review/${reviewId}/finalize`, { method: "POST" });
    expect(await cli.exited).toBe(0);
    expect(cli.stderr).toContain(`Pinpoint v99.0.0 is available (installed ${version}).`);
    expect(JSON.parse(cli.stdout).annotations).toEqual([]);
  } finally { cli.proc.kill(); }
});

it("checks the built revision against the live upstream before skipping the installer", () => {
  const repo = path.join(dir, "installed");
  const remote = path.join(dir, "remote");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  git(dir, "init", "-q", "-b", "main", remote);
  const lock = '{\n  "lockfileVersion": 1,\n  "packages": {}\n}\n';
  fs.writeFileSync(path.join(remote, "bun.lock"), lock);
  fs.writeFileSync(path.join(remote, "package.json"), JSON.stringify({ version }));
  fs.writeFileSync(path.join(remote, ".gitignore"), "dist/\n");
  fs.mkdirSync(path.join(remote, "site/s"), { recursive: true });
  fs.writeFileSync(path.join(remote, "site/s/index.html"), "published share viewer");
  const marker = path.join(dir, "installer-ran");
  fs.writeFileSync(path.join(remote, "install.sh"), 'echo ran >> "$MARKER"\ngit -C "$PINPOINT_DIR" pull --ff-only\n');
  git(remote, "add", ".");
  const commit = () => git(remote, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
  commit();
  git(dir, "clone", "-q", remote, repo);
  const bin = path.join(repo, "dist", "cli.js");
  fs.mkdirSync(path.dirname(bin));
  fs.writeFileSync(path.join(repo, "dist", "annotator.html"), "fixture");
  execFileSync("bun", ["build", path.resolve(import.meta.dirname!, "cli.ts"), "--target", "node",
    "--outfile", bin, "--define", "__BUILD_REVISION__=" + JSON.stringify(git(repo, "rev-parse", "HEAD"))]);
  const update = (installDir = repo) => spawnSync("node", [bin, "update"], {
    encoding: "utf8", env: { ...process.env, PINPOINT_DIR: installDir, MARKER: marker },
  });
  expect(update().stdout).toBe(`Pinpoint is already up to date (v${version}).\n`);
  expect(fs.existsSync(marker)).toBe(false);
  const lockPath = path.join(repo, "bun.lock");
  const metadataOnly = lock.replace('  "packages"', '  "configVersion": 0,\n  "packages"');
  fs.writeFileSync(lockPath, metadataOnly);
  const shareOutput = path.join(repo, "site/s/index.html");
  fs.writeFileSync(shareOutput, "regenerated by the previous installer");
  expect(update().stdout).toBe(`Pinpoint is already up to date (v${version}).\n`);
  expect(fs.readFileSync(lockPath, "utf8")).toBe(metadataOnly);
  expect(fs.readFileSync(shareOutput, "utf8")).toBe("regenerated by the previous installer");
  expect(fs.existsSync(marker)).toBe(false);
  const alias = path.join(dir, "alias");
  fs.symlinkSync(repo, alias, "dir");
  expect(update(alias).stdout).toBe(`Pinpoint is already up to date (v${version}).\n`);
  expect(fs.existsSync(marker)).toBe(false);
  fs.appendFileSync(lockPath, "\n");
  expect(update().stdout).not.toContain("already up to date");
  expect(fs.readFileSync(lockPath, "utf8")).toBe(metadataOnly + "\n");
  fs.writeFileSync(lockPath, lock);
  fs.renameSync(remote, remote + "-offline");
  const offline = update();
  expect(offline.status).not.toBe(0);
  expect(offline.stdout).not.toContain("already up to date");
  fs.renameSync(remote + "-offline", remote);
  fs.writeFileSync(path.join(repo, "untracked"), "dirty");
  expect(update().stdout).not.toContain("already up to date");
  fs.unlinkSync(path.join(repo, "untracked"));
  fs.writeFileSync(path.join(remote, "new-file"), "same version, different revision");
  git(remote, "add", ".");
  commit();
  const other = path.join(dir, "other-install");
  git(dir, "clone", "-q", repo, other);
  git(other, "remote", "set-url", "origin", remote);
  expect(update(other).status).toBe(0);
  expect(git(other, "rev-parse", "HEAD")).toBe(git(remote, "rev-parse", "HEAD"));
  expect(git(repo, "rev-parse", "HEAD")).not.toBe(git(remote, "rev-parse", "HEAD"));
  expect(update().status).toBe(0);
  expect(git(repo, "rev-parse", "HEAD")).toBe(git(remote, "rev-parse", "HEAD"));
  expect(update().stdout).not.toContain("already up to date"); // Still running the previous binary.
  expect(fs.readFileSync(marker, "utf8").trim().split("\n")).toHaveLength(6);
});
