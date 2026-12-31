import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";
import { shouldLoadAgain } from "./version";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
window.addEventListener("popstate", notify);

export function navigate(to: string, replace = false) {
  window.history[replace ? "replaceState" : "pushState"](null, "", to);
  window.scrollTo(0, 0);
  notify();
}

export const usePath = () =>
  useSyncExternalStore((fn) => (listeners.add(fn), () => void listeners.delete(fn)), () => window.location.pathname);

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        // The browser opens the page itself, and with it the newer portal.
        if (shouldLoadAgain()) return;
        e.preventDefault();
        navigate(href);
      }}
      {...rest}
    />
  );
}
