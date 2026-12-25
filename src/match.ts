/** Something that can be picked by name: a chat, or a channel in a workspace. */
export type Named<T> = { name: string; label: string; value: T };

/**
 * Pick one item by exact name, or by partial name when that is unambiguous.
 *
 * This never guesses. The same lookup decides where send_message delivers, so
 * taking the first of several matches could post as the user into the wrong
 * conversation. Several matches is an error that lists the options instead.
 */
export function pickByName<T>(items: Named<T>[], wanted: string, noun: string): T {
  const low = wanted.toLowerCase();
  const exact = items.filter((i) => i.name.toLowerCase() === low);
  const hits = exact.length ? exact : items.filter((i) => i.name.toLowerCase().includes(low));
  if (!low || !hits.length) throw new Error(`No ${noun} matching ${JSON.stringify(wanted)}`);
  if (hits.length > 1) {
    const shown = hits.slice(0, 10).map((h) => h.label).join("; ");
    const more = hits.length > 10 ? `; and ${hits.length - 10} more` : "";
    throw new Error(
      `${JSON.stringify(wanted)} matches ${hits.length} ${noun}s: ${shown}${more}. ` +
        "Use the exact name or the id."
    );
  }
  return hits[0].value;
}
