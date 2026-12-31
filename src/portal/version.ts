/** Notices that a newer portal is online. The next click on a link then loads it, so nobody has to refresh by hand. */
import { hasDraft } from "./editing";

const EVERY_MS = 5 * 60_000;
const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute("src");
let isOld = false;
let checkedAt = Date.now();
async function check() {
  if (isOld || !script || document.visibilityState !== "visible" || Date.now() - checkedAt < EVERY_MS) return;
  checkedAt = Date.now();
  const page = await fetch("/", { cache: "no-cache" }).then((res) => (res.ok ? res.text() : ""), () => "");
  // Only a real page counts, not an error page on the way.
  if (page.includes('id="root"') && !page.includes(script)) isOld = true;
}
setInterval(check, 60_000);
document.addEventListener("visibilitychange", check);

export const shouldLoadAgain = () => isOld && !hasDraft();
