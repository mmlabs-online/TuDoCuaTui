import { describe, expect, it } from "vitest";

import type { AdminDeletionPreview } from "@/data/aiAdmin";
import { confirmMatches, deletionView } from "./deletion";
import type { SectionLoad } from "./sectionState";

const UID = "11111111-1111-4111-8111-111111111111";

describe("confirmMatches", () => {
  it("email identifier matches regardless of case and surrounding spaces", () => {
    expect(confirmMatches(" ME@Example.com ", "me@example.com", UID)).toBe(true);
    expect(confirmMatches("me@example.org", "me@example.com", UID)).toBe(false);
  });
  it("NFD and NFC forms match; đ is not d", () => {
    const nfc = "Nguyễn.Đức@x.vn";
    expect(confirmMatches(nfc.normalize("NFD"), nfc, UID)).toBe(true);
    expect(confirmMatches("nguyen.duc@x.vn", nfc, UID)).toBe(false);
    expect(confirmMatches("Nguyễn.Dức@x.vn", nfc, UID)).toBe(false);
  });
  it("a user id identifier needs the exact string", () => {
    expect(confirmMatches(UID, UID, UID)).toBe(true);
    expect(confirmMatches(UID.replace(/1/g, "A"), UID, UID)).toBe(false);
    expect(confirmMatches(`${UID}x`, UID, UID)).toBe(false);
  });
  it("empty, whitespace-only and non-string input never match", () => {
    for (const v of ["", "   ", null, undefined, 5]) {
      expect(confirmMatches(v, "me@example.com", UID)).toBe(false);
      expect(confirmMatches(v, UID, UID)).toBe(false);
    }
    expect(confirmMatches("x", "", UID)).toBe(false);
  });
});

const ready = (o: Partial<AdminDeletionPreview> = {}): SectionLoad<AdminDeletionPreview> => ({
  state: "ready",
  data: {
    counts: { items: 1, photos: 1, renders: 1, renderBytes: 1 },
    protected: null,
    confirmIdentifier: "a@b.c",
    deletion: null,
    ...o,
  },
});
const job = (state: "scheduled" | "purging" | "done" | "cancelled") => ({
  state,
  scheduledAt: "2026-12-14T00:00:00.000Z",
  purgeAfter: "2026-12-21T00:00:00.000Z",
  finishedAt: null,
});

describe("deletionView", () => {
  it("loading and error are hidden", () => {
    expect(deletionView({ state: "loading" })).toEqual({ kind: "hidden" });
    expect(deletionView({ state: "error", error: "x", code: "network" })).toEqual({
      kind: "hidden",
    });
  });
  it("protected without a running job shows its reason", () => {
    for (const reason of ["owner", "self", "admin"] as const)
      for (const d of [null, job("cancelled"), job("done")])
        expect(deletionView(ready({ protected: reason, deletion: d }))).toEqual({
          kind: "protected",
          reason,
        });
  });
  it("a scheduled or purging job is shown even when protected (reason kept)", () => {
    for (const reason of ["owner", "self", "admin"] as const) {
      expect(deletionView(ready({ protected: reason, deletion: job("scheduled") }))).toEqual({
        kind: "scheduled",
        purgeAfter: "2026-12-21T00:00:00.000Z",
        protected: reason,
      });
      expect(deletionView(ready({ protected: reason, deletion: job("purging") })).kind).toBe(
        "purging",
      );
    }
  });
  it("scheduled, purging; none, cancelled and done are available", () => {
    expect(deletionView(ready({ deletion: job("scheduled") }))).toEqual({
      kind: "scheduled",
      purgeAfter: "2026-12-21T00:00:00.000Z",
      protected: null,
    });
    expect(deletionView(ready({ deletion: job("purging") })).kind).toBe("purging");
    for (const d of [null, job("cancelled"), job("done")])
      expect(deletionView(ready({ deletion: d }))).toEqual({ kind: "available" });
  });
});
