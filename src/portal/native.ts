/**
 * The owner's Android app shows this same portal and names itself in the user agent. A few things a browser does
 * by itself, such as saving a file, the app has to be asked for.
 */
type Bridge = { postMessage: (message: string) => void };
const bridge = () => (window as unknown as { ReactNativeWebView?: Bridge }).ReactNativeWebView;
export const inApp = typeof navigator !== "undefined" && / FitnessJourneyApp\//.test(navigator.userAgent);

/** Gives a file to the app, which saves it under Downloads and opens it. */
export async function saveInApp(file: Blob, name: string) {
  const url = await new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(new Error("The file could not be read"));
    reader.readAsDataURL(file);
  });
  const app = bridge();
  if (!app) throw new Error("The app does not answer");
  app.postMessage(JSON.stringify({ type: "save", name, mime: file.type, data: url.slice(url.indexOf(",") + 1) }));
}

export function printPage() {
  const app = inApp ? bridge() : undefined;
  if (app) app.postMessage(JSON.stringify({ type: "print" }));
  else window.print();
}
