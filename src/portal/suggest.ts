/** What a field can offer: something typed before, or something saved, with whose it is. */
export type Known = { value: string; name?: string };

const ROWS = 6;
const ENDINGS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "icloud.com"];

/** The same number, whether written 056 641 6386, +971566416386 or 00971 56-6416386. */
const digits = (text: string) => text.replace(/\D/g, "").replace(/^00/, "").replace(/^971/, "").replace(/^0/, "");
/** Two values with the same form are the same value. */
export const sameForm = (kind: string, text: string) => (kind === "phone" && digits(text)) || text.trim().toLowerCase();

/** The first of each value stays; a saved one lends its name to the one typed before. */
export function merge(kind: string, ...lists: Known[][]): Known[] {
  const all = new Map<string, Known>();
  for (const item of lists.flat()) {
    const form = sameForm(kind, item.value);
    const had = all.get(form);
    if (!had) all.set(form, item);
    else if (!had.name && item.name) all.set(form, { ...had, name: item.name });
  }
  return [...all.values()];
}

/** What starts with the typed letters comes first, then what contains them, then for an email the usual endings. */
export function suggest(kind: string, text: string, known: Known[]): Known[] {
  const letters = text.trim().toLowerCase();
  if (!letters) return [];
  const q = kind === "phone" && !/\p{L}/u.test(letters) ? digits(letters) : letters;
  if (!q) return [];
  const others = known.filter((k) => sameForm(kind, k.value) !== q);
  const starts = others.filter((k) => sameForm(kind, k.value).startsWith(q));
  const found = [...starts, ...others.filter((k) => !starts.includes(k) && (sameForm(kind, k.value).includes(q) || k.name?.toLowerCase().includes(q)))].slice(0, ROWS);
  if (kind !== "email" || others.length < known.length) return found;
  const [name, ending, more] = q.split("@");
  if (name.length < 3 || /\s/.test(q) || more !== undefined) return found;
  const endings = ENDINGS.filter((e) => e.startsWith(ending ?? "") && e !== ending).map((e) => ({ value: `${name}@${e}` }));
  return merge(kind, found, endings).slice(0, ROWS);
}
