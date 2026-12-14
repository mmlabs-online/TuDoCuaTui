import { describe, expect, it } from "vitest";

import { isAdminPath } from "./appPaths";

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
