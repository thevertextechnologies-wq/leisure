/** Knows whether somebody is in the middle of an entry, so nothing that happens by itself can disturb or lose it. */

/** Forms in which something was typed or chosen and that were not sent yet. */
const touched = new Set<HTMLFormElement>();
const listen = (type: string, then: (form: HTMLFormElement) => void) =>
  document.addEventListener(type, (e) => { const form = e.target instanceof Element && e.target.closest("form"); if (form) then(form); }, true);
// The tests read these files without a browser.
if (typeof document !== "undefined") {
  for (const type of ["input", "change"]) listen(type, (form) => void touched.add(form));
  for (const type of ["submit", "reset"]) listen(type, (form) => void touched.delete(form));
}
/** Sending failed: what was typed is still only here. */
export const stillEditing = (form: HTMLFormElement) => void touched.add(form);

/** A field where one writes a message keeps its own text, so the messages around it may go on (`data-live`). */
const isLive = (form: HTMLFormElement) => "live" in form.dataset;
const unsent = () => [...touched].filter((form) => form.isConnected || void touched.delete(form));

/** A window is open, or a form is being filled in: the data behind it stays as it is until that is done. */
export function isEditing() {
  if (typeof document === "undefined") return false;
  if (document.querySelector("dialog[open]") || unsent().some((form) => !isLive(form))) return true;
  const field = document.activeElement;
  const form = field?.matches("input, textarea, select") ? field.closest("form") : null;
  return !!form && !isLive(form);
}
/** Loading the page again would lose something: also a message that is not sent, or the open assistant. */
export const hasDraft = () => isEditing() || unsent().length > 0 || !!document.querySelector('form[data-live="assistant"]');
