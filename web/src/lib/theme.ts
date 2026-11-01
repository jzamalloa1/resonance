/**
 * The theme preference lives in a cookie so the inline script in layout.tsx
 * can apply it before first paint, with no flash and no request-time read
 * (which would make every page dynamic under Cache Components).
 */

export type ThemePreference = "dark" | "light" | "system";
export const THEME_COOKIE = "rs-theme";

/** Runs in <head> before paint: cookie → data-theme + CopilotKit's .dark class. */
export const THEME_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=([^;]*)/);var p=m?decodeURIComponent(m[1]):"dark";var t=p==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):(p==="light"?"light":"dark");var d=document.documentElement;d.setAttribute("data-theme",t);d.classList.toggle("dark",t==="dark");}catch(e){}})()`;

export function readThemePreference(): ThemePreference {
  const m = document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]*)`));
  const v = m ? decodeURIComponent(m[1]) : "dark";
  return v === "light" || v === "system" ? v : "dark";
}

export function resolveTheme(pref: ThemePreference): "dark" | "light" {
  if (pref !== "system") return pref;
  return matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(pref: ThemePreference) {
  const theme = resolveTheme(pref);
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.classList.toggle("dark", theme === "dark");
  // biome-ignore lint/suspicious/noDocumentCookie: the inline pre-paint script reads this cookie
  document.cookie = `${THEME_COOKIE}=${encodeURIComponent(pref)}; path=/; max-age=31536000; SameSite=Lax`;
  window.dispatchEvent(new CustomEvent("rs-theme", { detail: theme }));
}
