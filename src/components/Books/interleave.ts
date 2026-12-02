/**
 * Merges `extras` into `base` without reordering either list: one extra is
 * inserted after every `every` base items, and any extras left over are
 * appended. Items already in `base` keep their relative order.
 */
export const interleave = <T>(base: T[], extras: T[], every = 2): T[] => {
  const step = Math.max(1, Math.floor(every));
  const merged: T[] = [];
  let next = 0;

  base.forEach((item, index) => {
    merged.push(item);
    if ((index + 1) % step === 0 && next < extras.length) {
      merged.push(extras[next++]);
    }
  });

  return merged.concat(extras.slice(next));
};
