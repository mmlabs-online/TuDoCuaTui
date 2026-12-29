import { localToday } from "@/lib/dates";
import type { Item } from "@/types/item";
import { ApiError, PhotoSaveError } from "./apiErrors";
import type { Backup, RestoreSummary } from "./backup";
import { createAuthedFetch, type AuthOptions } from "./authFetch";
import { apiPhotoUrl, isUuid, itemToRow, rowToItem } from "./mappers";
import { preparePhoto } from "./photoPrep";
import { urlToBlob } from "./photos";
import type { SaveOptions, WardrobeRepo, WearOutcome } from "./repo";

type ApiItemRow = Parameters<typeof rowToItem>[0] & { primary_photo_id?: string | null };
type FetchFn = typeof fetch;

/** Items and photos through the Node API (`/api`), same origin. */
export function createHttpRepo(
  fetchFn: FetchFn = (...a) => fetch(...a),
  base = "/api",
  prepare: (src: Blob) => Promise<{ blob: Blob }> = preparePhoto,
  auth: AuthOptions = {},
): WardrobeRepo {
  const authedFetch = createAuthedFetch({ fetchFn, ...auth });
  /** `photo` is the same-origin `/api/photos/<id>` URL; `photoPath` is the item_photos id. */
  const toItem = (row: ApiItemRow): Item => ({
    ...rowToItem(row, apiPhotoUrl(row.primary_photo_id, base)),
    photoPath: row.primary_photo_id ?? undefined,
  });
  const call = async <T>(
    method: string,
    path: string,
    body?: unknown | Blob,
  ): Promise<T | null> => {
    const isBlob = body instanceof Blob;
    let res: Response;
    try {
      res = await authedFetch(base + path, {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined && { "Content-Type": isBlob ? "image/jpeg" : "application/json" }),
        },
        body: body === undefined ? undefined : isBlob ? body : JSON.stringify(body),
        cache: "no-store",
        credentials: "same-origin",
        redirect: "manual",
      });
    } catch (e) {
      throw e instanceof ApiError ? e : new ApiError(0, "network");
    }
    if (res.status === 204) return null;
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new ApiError(res.status, "unexpected");
    }
    if (!res.ok) {
      const e = (json as { error?: Record<string, string> } | null)?.error;
      if (!e?.code) throw new ApiError(res.status, "unexpected");
      const retryAfter = res.headers.get("Retry-After");
      throw new ApiError(
        res.status,
        e.code,
        e.field,
        e.reason,
        e.requestId,
        retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined,
      );
    }
    return json as T;
  };

  const postWear = async (id: string, body: object): Promise<WearOutcome> => {
    const r = await call<{ wear_count?: number; last_worn?: string | null; already?: boolean }>(
      "POST",
      `/items/${id}/wear`,
      body,
    );
    return { wearCount: r!.wear_count ?? 0, lastWorn: r!.last_worn ?? "", already: !!r!.already };
  };

  return {
    async list() {
      const r = await call<{ items: ApiItemRow[] }>("GET", "/items");
      return r!.items.map(toItem);
    },
    async locations() {
      const r = await call<{ locations: string[] }>("GET", "/locations");
      return r!.locations;
    },
    async save(item: Item, opts?: SaveOptions) {
      const id = isUuid(item.id) ? item.id : crypto.randomUUID();
      // Prepared first: a bad photo fails before anything is saved.
      const upload =
        item.photo.startsWith("data:") || item.photo.startsWith("blob:")
          ? (await prepare(await urlToBlob(item.photo))).blob
          : null;
      if (upload && opts?.withPrepared) item = await opts.withPrepared(upload, item);
      const { id: _i, location_id: _l, ...row } = itemToRow(item, null);
      const r = await call<{ item: ApiItemRow }>("PUT", `/items/${id}`, {
        ...row,
        location_name: item.location.trim() || null,
      });
      let saved = r!.item;
      try {
        if (upload) {
          saved = (await call<{ item: ApiItemRow }>("PUT", `/items/${id}/photo`, upload))!.item;
        } else if (item.removedPhotoId && !item.photoPath) {
          // Only an explicit removal in the editor; the server ignores the id if it is no longer the primary photo.
          await call("DELETE", `/items/${id}/photo?photo=${item.removedPhotoId}`);
          if (saved.primary_photo_id === item.removedPhotoId) {
            saved = { ...saved, primary_photo_id: null };
          }
        }
      } catch (cause) {
        throw new PhotoSaveError(toItem(saved), cause);
      }
      return toItem(saved);
    },
    async remove(item) {
      await call("DELETE", `/items/${item.id}`);
    },
    wear(item, delta) {
      return postWear(item.id, { delta, today: localToday() });
    },
    wearOn(item, day) {
      // No `today`: see parseWearInput in server/validate.js.
      return postWear(item.id, { delta: 1, worn_on: day });
    },
    async exportAll() {
      return (await call<Backup>("GET", "/backup"))!;
    },
    async restore(backup) {
      const r = await call<{ summary: RestoreSummary }>("POST", "/restore", backup);
      return r!.summary;
    },
  };
}
