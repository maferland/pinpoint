import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isNewer, RELEASES_API } from "./release-version.ts";

export async function checkForUpdate(current: string): Promise<void> {
  try {
    const root = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
    const dir = path.join(root, "pinpoint", "update-check");
    const today = new Date().toISOString().slice(0, 10);
    await mkdir(dir, { recursive: true });
    // Claim this UTC day before fetching, including on concurrent launches and failures.
    await writeFile(path.join(dir, today), "", { flag: "wx" });
    for (const name of await readdir(dir)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(name) && name < today) await unlink(path.join(dir, name));
    }
    const response = await fetch(RELEASES_API, { signal: AbortSignal.timeout(2000), redirect: "error" });
    if (!response.ok) return;
    const release = await response.json();
    if (release?.draft !== false || release.prerelease !== false || typeof release.tag_name !== "string") return;
    if (isNewer(current, release.tag_name)) {
      process.stderr.write(`Pinpoint ${release.tag_name} is available (installed ${current}). Run pinpoint update to upgrade.\n`);
    }
  } catch {
    // Already checked, unavailable cache or network: continue the review silently.
  }
}
