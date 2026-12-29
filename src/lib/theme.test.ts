import { afterEach, describe, expect, it } from "vitest";

import { applySavedTheme, applyTheme, THEME_COLORS, THEME_KEY } from "./theme";

const root = document.documentElement;

function addMeta(): HTMLMetaElement {
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  document.head.appendChild(meta);
  return meta;
}

afterEach(() => {
  document.head.innerHTML = "";
  root.classList.remove("dark");
  localStorage.clear();
});

describe("applyTheme", () => {
  it("sets the class and the theme-color meta both ways", () => {
    const meta = addMeta();
    applyTheme(true);
    expect(root.classList.contains("dark")).toBe(true);
    expect(meta.content).toBe(THEME_COLORS.dark);
    applyTheme(false);
    expect(root.classList.contains("dark")).toBe(false);
    expect(meta.content).toBe(THEME_COLORS.light);
  });

  it("works without the meta", () => {
    expect(() => applyTheme(true)).not.toThrow();
    expect(root.classList.contains("dark")).toBe(true);
  });
});

describe("applySavedTheme", () => {
  it("uses the saved value", () => {
    const meta = addMeta();
    localStorage.setItem(THEME_KEY, "dark");
    applySavedTheme();
    expect(root.classList.contains("dark")).toBe(true);
    expect(meta.content).toBe(THEME_COLORS.dark);
  });
});
