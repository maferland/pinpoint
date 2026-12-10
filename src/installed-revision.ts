import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

declare const __BUILD_REVISION__: string;

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: root, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  }).trimEnd();
}

// Used both when stamping the binary and when checking the installed checkout.
export function checkoutRevision(root: string): string {
  try {
    // The v0.14.1 installer regenerates the deployed share viewer. The CLI serves dist/annotator.html.
    const status = git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all",
      "--", ".", ":(top,exclude,literal)site/s/index.html");
    if (status) {
      if (status !== " M bun.lock\0" || git(root, "diff", "--summary", "--", "bun.lock")) return "";
      const committed = execFileSync("git", ["cat-file", "blob", "HEAD:bun.lock"], { cwd: root, encoding: "utf8" });
      const header = '{\n  "lockfileVersion": 1,\n';
      if (!committed.startsWith(header) || committed.includes('\n  "configVersion":')) return "";
      const expected = header + '  "configVersion": 0,\n' + committed.slice(header.length);
      if (!readFileSync(path.join(root, "bun.lock")).equals(Buffer.from(expected))) return "";
    }
    return git(root, "rev-parse", "HEAD");
  } catch {
    return "";
  }
}

export function isInstalledRevisionCurrent(root: string, installDir: string, installedVersion: string): boolean {
  try {
    if (typeof __BUILD_REVISION__ === "undefined" || !__BUILD_REVISION__) return false;
    if (realpathSync.native(installDir) !== realpathSync.native(root)) return false;
    if (checkoutRevision(root) !== __BUILD_REVISION__) return false;
    if (!existsSync(path.join(root, "dist", "annotator.html"))) return false;
    if (JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version !== installedVersion) return false;

    // Query the same upstream that install.sh's git pull follows, without trusting a cached remote ref.
    const branch = git(root, "symbolic-ref", "HEAD");
    const upstream = git(root, "for-each-ref", "--format=%(upstream:remotename)%09%(upstream:remoteref)", branch);
    const [remote, ref] = upstream.split("\t");
    if (!remote || !ref?.startsWith("refs/heads/")) return false;
    return git(root, "ls-remote", "--exit-code", "--refs", "--", remote, ref) === `${__BUILD_REVISION__}\t${ref}`;
  } catch {
    return false;
  }
}
