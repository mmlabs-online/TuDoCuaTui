// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CAP_MICRO_USD as MONTHLY_CAP_MICRO_USD } from "./aiConfigRules.js";
import { SHARED_IMAGE, SHARED_TEXT } from "./shared.js";
import { cheapestEstimate, createSpendMeter, USER_KINDS, wouldRefuse } from "./spend.js";
import { estimateMicroUsd, KIND_CEILINGS } from "./spendPrices.js";

const aiDir = import.meta.dirname;
const server = path.resolve(aiDir, "..");
const root = path.resolve(server, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules") return [];
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("spend meter (no database)", () => {
  const pool = {
    query: () => Promise.reject(new Error("pool touched")),
    connect: () => Promise.reject(new Error("pool touched")),
  };
  const meter = createSpendMeter(pool);

  it("reserve throws on a non-object, a non-string provider/model, an unknown kind, or any extra key before touching the pool", async () => {
    await expect(meter.reserve(null as never)).rejects.toThrow("reserve requires options object");
    await expect(meter.reserve([] as never)).rejects.toThrow("reserve requires options object");
    await expect(
      meter.reserve({ provider: 123 as never, model: "m", kind: "suggest" }),
    ).rejects.toThrow("provider and model must be strings");
    await expect(
      meter.reserve({ provider: "gemini", model: 123 as never, kind: "suggest" }),
    ).rejects.toThrow("provider and model must be strings");
    await expect(
      meter.reserve({ provider: "gemini", model: SHARED_TEXT.model, kind: "unknown" as never }),
    ).rejects.toThrow("unknown kind");
    await expect(
      meter.reserve({
        provider: "gemini",
        model: SHARED_TEXT.model,
        kind: "suggest",
        owner: true,
      } as never),
    ).rejects.toThrow("unexpected key in reserve options: owner");
    await expect(
      meter.reserve({
        provider: "gemini",
        model: SHARED_TEXT.model,
        kind: "suggest",
        userId: "11111111-1111-4111-8111-111111111111",
      } as never),
    ).rejects.toThrow("unexpected key in reserve options: userId");
  });

  it("reserve on a retired model id -> unpriced, pool untouched", async () => {
    for (const model of ["gemini-2.5-flash", "gemini-2.5-pro"]) {
      expect(await meter.reserve({ provider: "gemini", model, kind: "suggest" })).toEqual({
        status: "unpriced",
      });
    }
  });

  it("reserve of an unpriced model / prototype-key model returns { status: 'unpriced' } without touching the pool", async () => {
    expect(
      await meter.reserve({ provider: "gemini", model: "unpriced-model", kind: "suggest" }),
    ).toEqual({
      status: "unpriced",
    });
    expect(await meter.reserve({ provider: "gemini", model: "toString", kind: "suggest" })).toEqual(
      {
        status: "unpriced",
      },
    );
    expect(
      await meter.reserve({ provider: "gemini", model: SHARED_TEXT.model, kind: "sticker" }),
    ).toEqual({
      status: "unpriced",
    });
  });

  it("settle throws on a non-UUID spendId or a non-string outcome before touching the pool", async () => {
    await expect(meter.settle("not-a-uuid", "ok")).rejects.toThrow(
      "spendId must be a canonical UUID",
    );
    await expect(meter.settle("00000000-0000-0000-0000-000000000000", "ok")).rejects.toThrow(
      "spendId must be a canonical UUID",
    );
    await expect(
      meter.settle("11111111-1111-4111-8111-111111111111", 123 as never),
    ).rejects.toThrow("outcome must be a string");
  });

  it("migration kind check lists exactly Object.keys(KIND_CEILINGS)", () => {
    const dir = path.join(root, "db/migrations");
    // The effective list: the latest migration that re-adds the check, else the original table.
    const files = readdirSync(dir).sort();
    const file =
      files
        .filter((f) =>
          /add constraint ai_spend_ops_kind_check/.test(readFileSync(path.join(dir, f), "utf8")),
        )
        .at(-1) ?? files.find((f) => f.endsWith("_ai_spend_meter.sql"));
    expect(file).toBeDefined();
    const sql = readFileSync(path.join(dir, file as string), "utf8").replace(/^--.*$/gm, "");
    const m = /check \(kind in \(([^)]*)\)\)/.exec(sql);
    expect(m).not.toBeNull();
    const kinds = (m as RegExpExecArray)[1].split(",").map((s) => s.trim().replace(/^'|'$/g, ""));
    expect([...kinds].sort()).toEqual(Object.keys(KIND_CEILINGS).sort());
  });

  it("static: spend.js and spendPrices.js never match /owner|TUDO_OWNER_SUB|rateLimit|inflight/i", () => {
    const re = /owner|TUDO_OWNER_SUB|rateLimit|inflight/i;
    const spendSrc = readFileSync(path.join(aiDir, "spend.js"), "utf8");
    const spendPricesSrc = readFileSync(path.join(aiDir, "spendPrices.js"), "utf8");
    expect(spendSrc).not.toMatch(re);
    expect(spendPricesSrc).not.toMatch(re);
  });

  it("only app.js imports spend.js (the AI spend cap, F-706.4, and the default meter for GET /api/admin/spend, F-706.5); only spend.js imports spendPrices.js (plus the suggest size guard); only spend.js and db.js mention withSpendMeter", () => {
    const files = [...walk(server), ...walk(path.join(root, "src"))].filter(
      (f) => /\.(js|ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    );
    const importers = (name: string) =>
      files.filter((f) =>
        new RegExp(`from\\s+["'][^"']*/${name}\\.js["']`).test(readFileSync(f, "utf8")),
      );
    expect(importers("spend").map((f) => path.basename(f))).toEqual(["app.js"]);
    // suggestOutfits.js only reads KIND_CEILINGS.suggest for its prompt-size guard (F-712.2); it never prices or reserves.
    expect(importers("spendPrices").map((f) => path.basename(f))).toEqual([
      "spend.js",
      "suggestOutfits.js",
    ]);

    const withSpendMeterUsers = files.filter((f) =>
      readFileSync(f, "utf8").includes("withSpendMeter"),
    );
    expect(withSpendMeterUsers.map((f) => path.basename(f)).sort()).toEqual(["db.js", "spend.js"]);
  });

  it("backup.js never mentions ai_spend", () => {
    const backupSrc = readFileSync(path.join(server, "backup.js"), "utf8");
    expect(backupSrc).not.toMatch(/ai_spend/);
  });
});

describe("cap helpers (F-706.9)", () => {
  it("wouldRefuse: spent + est > CAP is true; spent + est = CAP is false; null est is true", () => {
    expect(wouldRefuse(MONTHLY_CAP_MICRO_USD - 10, 11, MONTHLY_CAP_MICRO_USD)).toBe(true);
    expect(wouldRefuse(MONTHLY_CAP_MICRO_USD - 10, 10, MONTHLY_CAP_MICRO_USD)).toBe(false);
    expect(wouldRefuse(0, 10, MONTHLY_CAP_MICRO_USD)).toBe(false);
    expect(wouldRefuse(0, 1, 0)).toBe(true);
    expect(wouldRefuse(0, 0, 0)).toBe(false);
    expect(wouldRefuse(0, null, MONTHLY_CAP_MICRO_USD)).toBe(true);
  });

  it("cheapestEstimate: gemini shared model is the smaller of the photo_fill and suggest estimates; unknown model is null; USER_KINDS", () => {
    const photo = estimateMicroUsd("gemini", SHARED_TEXT.model, "photo_fill");
    expect(photo).toBe(15040);
    // F-712.2: the suggest ceiling (30 candidates) is now below the photo ceiling, so it is the cheaper kind.
    const suggest = estimateMicroUsd("gemini", SHARED_TEXT.model, "suggest");
    expect(cheapestEstimate("gemini", SHARED_TEXT.model)).toBe(Math.min(photo!, suggest!));
    expect(cheapestEstimate("gemini", "no-such-model")).toBeNull();
    expect([...USER_KINDS]).toEqual(["photo_fill", "suggest"]);
  });

  it("capReached for an unpriced model is true without touching the pool", async () => {
    const pool = {
      query: () => Promise.reject(new Error("pool touched")),
      connect: () => Promise.reject(new Error("pool touched")),
    };
    expect(
      await createSpendMeter(pool).capReached({ provider: "gemini", model: "no-such-model" }),
    ).toBe(true);
  });

  it("capReached with kind: unpriced -> true without the pool; unknown kind throws; without kind openai is true (why kind is needed)", async () => {
    const pool = {
      query: () => Promise.reject(new Error("pool touched")),
      connect: () => Promise.reject(new Error("pool touched")),
    };
    const meter = createSpendMeter(pool);
    expect(
      await meter.capReached({
        provider: "gemini",
        model: SHARED_TEXT.model,
        kind: "outfit_render",
      }),
    ).toBe(true);
    await expect(
      meter.capReached({ provider: "openai", model: SHARED_IMAGE.model, kind: "nope" }),
    ).rejects.toThrow("unknown kind");
    expect(await meter.capReached({ provider: "openai", model: SHARED_IMAGE.model })).toBe(true);
    expect(estimateMicroUsd("openai", SHARED_IMAGE.model, "outfit_render")).not.toBeNull();
  });
});
