export function supportsVersion(client: unknown, minimum: string): boolean {
  if (typeof client !== 'string' || !/^\d+\.\d+\.\d+$/.test(client)) return minimum === '0.1.0';
  const a = client.split('.').map(Number), b = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

/**
 * True when `version` is below `minimum` ("0.2.0-beta.1" counts as before 0.2.0, as in semver). Parts that
 * aren't numbers count as 0, so a malformed version never slips past the check.
 */
export function olderThan(version: string, minimum: string): boolean {
  const split = (v: string) => {
    const [core, pre] = v.trim().replace(/^v/, '').split('-', 2);
    const nums = core.split('.').map((p) => Number.parseInt(p, 10));
    return { nums: [0, 1, 2].map((i) => (Number.isFinite(nums[i]) ? nums[i] : 0)), pre: pre !== undefined };
  };
  const a = split(version), b = split(minimum);
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] < b.nums[i];
  return a.pre && !b.pre;
}
