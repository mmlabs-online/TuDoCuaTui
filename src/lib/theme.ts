export const THEME_KEY = "tu-do-theme";

/** `--bg` of each theme (src/index.css); also the browser bar and the manifest colour. */
export const THEME_COLORS = { light: "#f6f1e7", dark: "#14201b" } as const;

export function applyTheme(dark: boolean): void {
  document.documentElement.classList.toggle("dark", dark);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLORS[dark ? "dark" : "light"]);
}

/** Applies the saved theme before the first render so the login screen matches it. */
export function applySavedTheme(): void {
  let dark = false;
  try {
    dark = localStorage.getItem(THEME_KEY) === "dark";
  } catch {
    // storage unavailable: stay light
  }
  applyTheme(dark);
}
