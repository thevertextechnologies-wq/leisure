import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loadLanguage } from "./i18n";
import "./portal.css";

// After an update the old page asks for files that are gone: load the new version, once.
window.addEventListener("vite:preloadError", (event) => {
  if (sessionStorage.getItem("leisure.reloaded") === "1") return;
  event.preventDefault();
  sessionStorage.setItem("leisure.reloaded", "1");
  window.location.reload();
});

// The app's texts are read while its files load, so the language comes first.
void loadLanguage().then(() => import("./App")).then(({ App }) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  setTimeout(() => sessionStorage.removeItem("leisure.reloaded"), 10_000);
});
