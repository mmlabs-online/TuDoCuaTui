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
  | { kind: "scheduled"; purgeAfter: string }
  | { kind: "purging"; purgeAfter: string };

/** What the panel shows. Loading and errors show nothing (fail closed). */
export function deletionView(load: SectionLoad<AdminDeletionPreview>): DeletionView {
  if (load.state !== "ready") return { kind: "hidden" };
  const { protected: reason, deletion } = load.data;
  if (reason) return { kind: "protected", reason };
  if (deletion?.state === "scheduled")
    return { kind: "scheduled", purgeAfter: deletion.purgeAfter };
  if (deletion?.state === "purging") return { kind: "purging", purgeAfter: deletion.purgeAfter };
  return { kind: "available" };
}
