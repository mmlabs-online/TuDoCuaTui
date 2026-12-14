import type { AdminDeletionPreview, DeletionProtected } from "@/data/aiAdmin";
import type { SectionLoad } from "./sectionState";

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase();

/**
 * Same rule as the server: an email identifier ignores case, surrounding spaces and Unicode form; a user id
 * must match exactly (surrounding spaces trimmed). The button is enabled exactly when the server would accept.
 */
export function confirmMatches(input: unknown, identifier: string, userId: string): boolean {
  if (typeof input !== "string" || identifier === "") return false;
  if (identifier === userId) return input.trim() === userId;
  const a = norm(input);
  return a !== "" && a === norm(identifier);
}

export type DeletionView =
  | { kind: "hidden" }
  | { kind: "protected"; reason: DeletionProtected }
  | { kind: "available" }
  | { kind: "scheduled"; purgeAfter: string; protected: DeletionProtected | null }
  | { kind: "purging"; purgeAfter: string; protected: DeletionProtected | null };

/** What the panel shows. Loading and errors show nothing (fail closed). */
export function deletionView(load: SectionLoad<AdminDeletionPreview>): DeletionView {
  if (load.state !== "ready") return { kind: "hidden" };
  const { protected: reason, deletion } = load.data;
  // A running job is always shown (and a scheduled one stays cancellable, except for self), even when the
  // target became protected after it was scheduled.
  if (deletion?.state === "scheduled" || deletion?.state === "purging")
    return { kind: deletion.state, purgeAfter: deletion.purgeAfter, protected: reason };
  if (reason) return { kind: "protected", reason };
  return { kind: "available" };
}
