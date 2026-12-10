export const RELEASES_API = "https://api.github.com/repos/maferland/pinpoint/releases/latest";

const stable = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isNewer(current: string, latest: string): boolean {
  const installed = stable.exec(current);
  const release = stable.exec(latest);
  if (!installed || !release) return false;
  for (let i = 1; i <= 3; i++) {
    const a = BigInt(installed[i]);
    const b = BigInt(release[i]);
    if (a !== b) return b > a;
  }
  return false;
}
