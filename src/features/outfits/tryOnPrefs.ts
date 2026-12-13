import { characterLabel, isTryOnCharacterId } from "@/constants/characters";
import type { AiCharacter } from "@/data/aiRender";

export const CHARACTER_KEY = "tu-do-character";
export const AI_RENDER_NOTICE_KEY = "tu-do-ai-render-notice-v1";

/** The character chosen on this device, or null. Unknown ids and a blocked storage read as null. */
export function loadCharacter(): string | null {
  try {
    const id = localStorage.getItem(CHARACTER_KEY);
    return isTryOnCharacterId(id) ? id : null;
  } catch {
    return null;
  }
}

export function saveCharacter(id: string | null): void {
  try {
    if (id !== null && isTryOnCharacterId(id)) localStorage.setItem(CHARACTER_KEY, id);
    else localStorage.removeItem(CHARACTER_KEY);
  } catch {
    // Storage blocked: the choice lasts until the panel closes.
  }
}

/** Server characters that are ready and have a client label, in server order. */
export function offeredCharacters(list: AiCharacter[]): AiCharacter[] {
  return list.filter((c) => c.ready && characterLabel(c.id) !== null);
}

/** The stored id when it is offered, else the first offered id, else null. */
export function pickCharacter(stored: string | null, list: AiCharacter[]): string | null {
  const offered = offeredCharacters(list);
  if (stored !== null && offered.some((c) => c.id === stored)) return stored;
  return offered[0]?.id ?? null;
}

/** True only for the exact stored value "1". A blocked storage reads as not accepted (the notice shows each time). */
export function loadNoticeAccepted(): boolean {
  try {
    return localStorage.getItem(AI_RENDER_NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveNoticeAccepted(): void {
  try {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
  } catch {
    // Storage blocked: the notice shows again on the next paid tap.
  }
}
