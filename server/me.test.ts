import { describe, expect, it } from "vitest";
import { canAdmin, isOwner, isOwnerOnlyRoute, meBody, roleOf } from "./me.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { OWNER_A, OWNER_B } from "./test/auth.js";

describe("meBody", () => {
  it('owner sub -> role "owner"', () => {
    expect(meBody({ userId: OWNER_A, email: "a@example.com", ownerSub: OWNER_A }).role).toBe(
      "owner",
    );
  });

  it('other sub -> role "user"; ownerSub null -> "user"', () => {
    expect(meBody({ userId: OWNER_A, email: "a@example.com", ownerSub: OWNER_B }).role).toBe(
      "user",
    );
    expect(meBody({ userId: OWNER_A, email: "a@example.com", ownerSub: null }).role).toBe("user");
  });

  it("returns exactly {id, email, role}; email null passes through", () => {
    expect(meBody({ userId: OWNER_A, email: null, ownerSub: null })).toEqual({
      id: OWNER_A,
      email: null,
      role: "user",
    });
  });
});

describe("isOwner", () => {
  it("true only for equal ids; false for a null or undefined ownerSub", () => {
    expect(isOwner(OWNER_A, OWNER_A)).toBe(true);
    expect(isOwner(OWNER_A, OWNER_B)).toBe(false);
    expect(isOwner(OWNER_A, null)).toBe(false);
    expect(isOwner(OWNER_A, undefined)).toBe(false);
  });
});

describe("roleOf / canAdmin", () => {
  it("roleOf: owner wins over the admin flag; admin; user; ownerSub null + isAdmin true -> admin", () => {
    expect(roleOf(OWNER_A, OWNER_A, true)).toBe("owner");
    expect(roleOf(OWNER_A, OWNER_A, false)).toBe("owner");
    expect(roleOf(OWNER_A, OWNER_B, true)).toBe("admin");
    expect(roleOf(OWNER_A, OWNER_B, false)).toBe("user");
    expect(roleOf(OWNER_A, null, true)).toBe("admin");
  });

  it("canAdmin: owner true, isAdmin true true, else false; non-boolean truthy isAdmin is false", () => {
    expect(canAdmin(OWNER_A, OWNER_A, false)).toBe(true);
    expect(canAdmin(OWNER_A, OWNER_B, true)).toBe(true);
    expect(canAdmin(OWNER_A, OWNER_B, false)).toBe(false);
    expect(canAdmin(OWNER_A, null, undefined)).toBe(false);
    expect(canAdmin(OWNER_A, OWNER_B, "true")).toBe(false);
    expect(canAdmin(OWNER_A, OWNER_B, 1)).toBe(false);
  });

  it("meBody returns exactly {id,email,role} for all three roles", () => {
    const e = "a@example.com";
    expect(meBody({ userId: OWNER_A, email: e, ownerSub: OWNER_A, isAdmin: true })).toEqual({
      id: OWNER_A,
      email: e,
      role: "owner",
    });
    expect(meBody({ userId: OWNER_A, email: e, ownerSub: OWNER_B, isAdmin: true }).role).toBe(
      "admin",
    );
    expect(meBody({ userId: OWNER_A, email: e, ownerSub: OWNER_B, isAdmin: false })).toEqual({
      id: OWNER_A,
      email: e,
      role: "user",
    });
  });

  it("isOwnerOnlyRoute: PUT/DELETE ai-keys/:provider true; the rest false", () => {
    expect(isOwnerOnlyRoute("/api/admin/ai-keys/:provider", "PUT")).toBe(true);
    expect(isOwnerOnlyRoute("/api/admin/ai-keys/:provider", "DELETE")).toBe(true);
    expect(isOwnerOnlyRoute("/api/admin/ai-keys", "GET")).toBe(false);
    expect(isOwnerOnlyRoute("/api/admin/ai-keys/:provider/test", "POST")).toBe(false);
    expect(isOwnerOnlyRoute("/api/admin/credits/settings", "PUT")).toBe(false);
    expect(isOwnerOnlyRoute("/api/admin/spend", "GET")).toBe(false);
    expect(isOwnerOnlyRoute("/api/admin/characters", "GET")).toBe(false);
  });

  it("static: rateLimit.js, inflight.js, photoQuota.js, weather.js never mention isAdmin or tudocuatui:admin", () => {
    for (const f of ["ai/rateLimit.js", "inflight.js", "photoQuota.js", "weather.js"]) {
      const src = readFileSync(path.join(process.cwd(), "server", f), "utf8");
      expect(src, f).not.toMatch(/isAdmin|tudocuatui:admin/);
    }
  });
});
