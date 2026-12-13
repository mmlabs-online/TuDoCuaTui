import { afterEach, describe, expect, it, vi } from "vitest";

import type { AiCharacter } from "@/data/aiRender";
import {
  AI_RENDER_NOTICE_KEY,
  CHARACTER_KEY,
  loadCharacter,
  loadNoticeAccepted,
  offeredCharacters,
  pickCharacter,
  saveCharacter,
  saveNoticeAccepted,
} from "./tryOnPrefs";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const ch = (id: string, ready = true): AiCharacter => ({ id, version: 1, ready });

describe("character choice", () => {
  it("is null by default; an unknown stored id reads as null", () => {
    expect(loadCharacter()).toBeNull();
    localStorage.setItem(CHARACTER_KEY, "tre-em");
    expect(loadCharacter()).toBeNull();
  });

  it("save then load; an unknown id removes the entry", () => {
    saveCharacter("nam");
    expect(loadCharacter()).toBe("nam");
    saveCharacter("tre-em");
    expect(localStorage.getItem(CHARACTER_KEY)).toBeNull();
    saveCharacter("nu");
    saveCharacter(null);
    expect(loadCharacter()).toBeNull();
  });

  it("offeredCharacters drops not-ready and unlabelled ids and keeps server order", () => {
    const list = [ch("nam"), ch("nu", false), ch("tre-em"), ch("nu")];
    expect(offeredCharacters(list).map((c) => c.id)).toEqual(["nam", "nu"]);
  });

  it("pickCharacter keeps the stored id when offered, else the first offered, else null", () => {
    const list = [ch("nu"), ch("nam")];
    expect(pickCharacter("nam", list)).toBe("nam");
    expect(pickCharacter(null, list)).toBe("nu");
    expect(pickCharacter("nam", [ch("nu"), ch("nam", false)])).toBe("nu");
    expect(pickCharacter("tre-em", list)).toBe("nu");
    expect(pickCharacter("nu", [ch("nu", false), ch("nam", false)])).toBeNull();
    expect(pickCharacter("nu", [])).toBeNull();
  });
});

describe("AI notice flag", () => {
  it("is not accepted by default", () => {
    expect(loadNoticeAccepted()).toBe(false);
  });

  it("is accepted only for the exact value 1, under the versioned key", () => {
    expect(AI_RENDER_NOTICE_KEY).toBe("tu-do-ai-render-notice-v1");
    saveNoticeAccepted();
    expect(localStorage.getItem("tu-do-ai-render-notice-v1")).toBe("1");
    expect(loadNoticeAccepted()).toBe(true);
    for (const v of ["true", "0", "", "2"]) {
      localStorage.setItem(AI_RENDER_NOTICE_KEY, v);
      expect(loadNoticeAccepted()).toBe(false);
    }
  });

  it("an old key does not count", () => {
    localStorage.setItem("tu-do-ai-render-notice", "1");
    expect(loadNoticeAccepted()).toBe(false);
  });
});

describe("blocked storage", () => {
  it("reads null / not accepted and saves do not throw", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(boom);
    expect(loadCharacter()).toBeNull();
    expect(loadNoticeAccepted()).toBe(false);
    expect(() => saveCharacter("nu")).not.toThrow();
    expect(() => saveCharacter(null)).not.toThrow();
    expect(() => saveNoticeAccepted()).not.toThrow();
  });
});
