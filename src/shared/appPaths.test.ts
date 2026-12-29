import { describe, expect, it } from "vitest";

import { isAdminPath, SHELL_NAVIGATIONS } from "./appPaths";
import { TOKEN_PAGES } from "./tokenPages";

describe("isAdminPath", () => {
  it("accepts /admin and one trailing slash", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/")).toBe(true);
  });
  it.each([
    "/Admin",
    "/admin/keys",
    "/adminx",
    "/admin//",
    "/",
    "/verify-email",
    "/reset-password",
  ])("rejects %s", (p) => {
    expect(isAdminPath(p)).toBe(false);
  });
});

describe("SHELL_NAVIGATIONS", () => {
  const allowed = (p: string) => SHELL_NAVIGATIONS.some((re) => re.test(p));

  it.each(["/", "/?x=1", "/admin", "/admin/", "/admin?x=1"])("allows %s", (p) => {
    expect(allowed(p)).toBe(true);
  });

  it.each(Object.values(TOKEN_PAGES).flatMap((p) => [p, `${p}/`, `${p}?x=1`]))(
    "rejects token page %s",
    (p) => {
      expect(allowed(p)).toBe(false);
    },
  );

  it.each(["/api", "/api/items?x=1", "/healthz", "/readyz", "/version.txt", "/adminx", "/x/y"])(
    "rejects %s",
    (p) => {
      expect(allowed(p)).toBe(false);
    },
  );
});
