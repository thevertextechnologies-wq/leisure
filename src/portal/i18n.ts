/** The portal's language. Texts are written in English in the code and looked up in languages/*.ts. */
export const languages = { en: "English", ar: "العربية", ur: "اردو", hi: "हिन्दी" } as const;
export type Language = keyof typeof languages;
export type Dictionary = Record<string, string>;

const KEY = "leisure.language";
function saved(): Language {
  try {
    const value = localStorage.getItem(KEY) ?? "";
    if (value in languages) return value as Language;
  } catch {
    // Storage is blocked: use English.
  }
  return "en";
}
export const language = saved();
export const isRtl = language === "ar" || language === "ur";
/** Dates in the chosen language, always with the digits used on receipts and cards. */
export const locale = { en: "en-GB", ar: "ar-AE-u-nu-latn", ur: "ur-PK-u-nu-latn", hi: "hi-IN-u-nu-latn" }[language];

let texts: Dictionary = {};
let messages: Dictionary = {};
export const missing = new Set<string>();

/** Loaded before the app starts, so no screen ever appears in two languages. */
export async function loadLanguage() {
  document.documentElement.lang = language;
  document.documentElement.dir = isRtl ? "rtl" : "ltr";
  const load = { en: null, ar: () => import("./languages/ar"), ur: () => import("./languages/ur"), hi: () => import("./languages/hi") }[language];
  if (load) ({ texts, messages } = await load());
}

/** Reloads, so every screen starts in the new language. */
export function setLanguage(next: Language) {
  localStorage.setItem(KEY, next);
  window.location.reload();
}

export type Values = Record<string, string | number>;
const fill = (text: string, values?: Values) => (values ? text.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole)) : text);

/** t("{n} of {total} booked", { n, total }) */
export function t(text: string, values?: Values) {
  const found = texts[text];
  if (found === undefined && language !== "en") missing.add(text);
  return fill(found ?? text, values);
}

let patterns: { test: RegExp; names: string[]; text: string }[] | undefined;
/** Texts made by the server arrive complete: "3 clients waiting for a reply" finds "{n} clients waiting for a reply". */
export function tServer(text: string): string {
  if (language === "en") return text;
  if (messages[text] !== undefined) return messages[text];
  patterns ??= Object.keys(messages).filter((key) => /\{\w+\}/.test(key)).map((key) => {
    const names: string[] = [];
    const source = key.split(/(\{\w+\})/).map((part) => {
      if (!/^\{\w+\}$/.test(part)) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(part.slice(1, -1));
      return part === "{n}" ? "(\\d+)" : "(.+?)";
    });
    return { test: new RegExp(`^${source.join("")}$`), names, text: messages[key] };
  }).sort((a, b) => b.test.source.length - a.test.source.length);
  for (const { test, names, text: translated } of patterns) {
    const hit = test.exec(text);
    if (hit) return fill(translated, Object.fromEntries(names.map((name, i) => [name, hit[i + 1]])));
  }
  missing.add(text);
  return text;
}
