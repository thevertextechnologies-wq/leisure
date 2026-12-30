import { createContext, use, useEffect, useId, useRef, useState, type InputHTMLAttributes, type Ref } from "react";
import { DESK } from "../../../shared/config";
import { api } from "../api";
import { t } from "../i18n";
import { merge, sameForm, suggest, type Known } from "../suggest";
import type { ClientRow, User } from "../types";

const MOST = 200;

let user: User | null = null;
/** Each person has their own lists in each organization, on this device only. */
export const setTypist = (next: User) => { user = next; };
const key = (kind: string) => `leisure.typed.${user?.companyId}.${user?.email}.${kind}`;
function typedBefore(kind: string): Known[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key(kind)) ?? "[]");
    return Array.isArray(list) ? list.filter((v) => typeof v === "string").map((value) => ({ value })) : [];
  } catch {
    return [];
  }
}
export function rememberTyped(kind: string, text: string) {
  const value = kind === "email" ? text.trim().toLowerCase() : text.trim();
  if (!value || !user) return;
  try {
    localStorage.setItem(key(kind), JSON.stringify(merge(kind, [{ value }], typedBefore(kind)).slice(0, MOST).map((k) => k.value)));
  } catch { /* without storage only what is saved in the portal is suggested */ }
}

let clients: { company: string; at: number; rows: Promise<ClientRow[]> } | null = null;
/** The clients' emails and phone numbers, for the people who may see them. */
async function saved(kind: string): Promise<Known[]> {
  if ((kind !== "email" && kind !== "phone") || !user || !DESK.includes(user.role) || !user.modules.includes("clients")) return [];
  if (clients?.company !== user.companyId || Date.now() - clients.at > 30_000) clients = { company: user.companyId, at: Date.now(), rows: api<ClientRow[]>("GET", "/clients").catch(() => []) };
  return (await clients.rows).flatMap((c) => (c[kind] ? [{ value: c[kind], name: c.name }] : []));
}

/** The words above the field, so an open list is not read as part of its name. */
export const FieldLabel = createContext<string | undefined>(undefined);

type Props = InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement>; kind: string; choices?: string[] };
/** A text field that offers what was typed in it before. One press completes it. `Input` uses it by itself. */
export function SuggestInput({ kind, choices, onChange, onFocus, onBlur, onKeyDown, className, ...rest }: Props) {
  const [text, setText] = useState<string | null>(null);
  const [known, setKnown] = useState<Known[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const given = useRef(choices);
  given.current = choices;
  const label = use(FieldLabel);
  const id = useId();
  const field = () => box.current!.querySelector("input")!;
  useEffect(() => {
    const input = field();
    // The list the form offers itself is in the chosen language, so it is not kept.
    const keep = () => { if (!given.current?.includes(input.value.trim())) rememberTyped(kind, input.value); };
    const form = input.form;
    form?.addEventListener("submit", keep);
    return () => form?.removeEventListener("submit", keep);
  }, [kind]);
  const load = () => {
    const here = merge(kind, typedBefore(kind), (choices ?? []).map((value) => ({ value })));
    setKnown(here);
    void saved(kind).then((more) => { if (more.length) setKnown(merge(kind, here, more)); });
  };

  const typed = text ?? "";
  const fits = (k: Known) => !rest.maxLength || k.value.length <= rest.maxLength;
  const rows = !open ? [] : typed.trim() ? suggest(kind, typed, known.filter(fits)) : (choices ?? []).map((value): Known => ({ value }));
  const own = sameForm(kind, String(rest.defaultValue ?? ""));
  const owner = text && sameForm(kind, text) !== own ? known.find((k) => k.name && sameForm(kind, k.value) === sameForm(kind, text))?.name : undefined;
  const ltr = kind === "email" || kind === "phone";
  useEffect(() => { if (rows.length) list.current?.scrollIntoView({ block: "nearest" }); }, [rows.length]);
  useEffect(() => { if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);

  const choose = (value: string) => {
    // As if it was typed, so it works for every form, however the form keeps its values.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
    setOpen(false);
    setActive(-1);
  };
  return (
    <span ref={box} className="relative block w-full min-w-0">
      <input
        aria-label={rows.length || owner ? label : undefined} {...(ltr && { dir: "ltr" })} {...(kind === "email" && { autoCapitalize: "none", spellCheck: false })} {...rest}
        className={ltr ? `${className} rtl:text-right` : className} autoComplete="off"
        role="combobox" aria-autocomplete="list" aria-expanded={rows.length > 0} aria-controls={id} aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        onFocus={(e) => { load(); if (choices && !e.target.value) { setText(""); setOpen(true); } onFocus?.(e); }}
        onChange={(e) => { if (!open) load(); setText(e.target.value); setOpen(true); setActive(-1); onChange?.(e); }}
        onBlur={(e) => { setOpen(false); setActive(-1); onBlur?.(e); }}
        onKeyDown={(e) => {
          if (rows.length && !e.nativeEvent.isComposing) {
            const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? (active < 0 ? 0 : -1) : 0;
            const picked = e.key === "Enter" && active >= 0;
            if (step || e.key === "ArrowUp") setActive((active + step + rows.length) % rows.length);
            if (picked) choose(rows[active].value);
            if (e.key === "Escape") setOpen(false);
            if (step || picked || e.key === "ArrowUp" || e.key === "Escape") return e.preventDefault();
          }
          // Sent or added: what was just typed is offered from the next letter on.
          if (e.key === "Enter") setOpen(false);
          onKeyDown?.(e);
        }}
      />
      {rows.length > 0 && (
        <span ref={list} id={id} role="listbox" aria-label={t("Suggestions")} className="absolute inset-x-0 top-full z-20 mt-1.5 block max-h-64 overflow-y-auto rounded-2xl bg-silk p-1.5 text-ink shadow-2xl ring-1 ring-navy/15">
          {rows.map((row, i) => (
            // Keeps the focus in the field, so the list is still there when the finger or mouse lifts.
            <span key={row.value} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onPointerMove={() => setActive(i)} onClick={(e) => { e.preventDefault(); choose(row.value); }}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 text-sm ${i === active ? "bg-gold-soft" : ""}`}>
              <bdi dir={ltr ? "ltr" : undefined} className="min-w-0 truncate font-medium">{row.value}</bdi>{row.name && <span className="max-w-[45%] shrink-0 truncate text-xs font-normal text-muted">{row.name}</span>}
            </span>
          ))}
        </span>
      )}
      {owner && <span role="status" className="mt-1 block text-xs font-medium text-gold-dark">{kind === "email" ? t("{name} already has this email.", { name: owner }) : t("{name} already has this phone number.", { name: owner })}</span>}
    </span>
  );
}
