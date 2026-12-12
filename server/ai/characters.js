// @ts-check
// The two app-wide generated characters (F-711.3, D59(9)): fixed text descriptions, never user input and never a
// photo. Pure constants and helpers, no I/O. Changing a description means bumping its promptVersion and generating
// again; existing renders stay until a redraw tap (OQ-22, D59(4)).

/** Shared look of both characters, adapted from the F-705 try-on style text. */
export const CHARACTER_STYLE =
  "Stylized 3D animated feature-film character render (3D CGI look, NOT a photo, NOT a 2D illustration): " +
  "smooth soft-shaded 3D skin, slightly stylized proportions (head a bit large, big expressive brown eyes, small nose), " +
  "soft global illumination, gentle rim light. Full body from head to shoes, standing upright facing the viewer, " +
  "arms relaxed at the sides. Wearing a plain fitted light-grey crew-neck T-shirt, plain light-grey knee-length shorts " +
  "and plain white sneakers, with no logos or patterns. Background: plain soft pastel light-blue gradient, soft " +
  "contact shadow under the feet. No text, no logo, no frame, no extra people.";

/** @typedef {{ id: string, promptVersion: number, description: string }} Character */

/** @type {readonly Readonly<Character>[]} */
export const CHARACTERS = Object.freeze([
  Object.freeze({
    id: "nu",
    promptVersion: 1,
    description:
      "A friendly young Vietnamese woman with a short dark bob haircut and a warm smile.",
  }),
  Object.freeze({
    id: "nam",
    promptVersion: 1,
    description: "A friendly young Vietnamese man with short neat dark hair and a warm smile.",
  }),
]);

/** @type {readonly string[]} */
export const CHARACTER_IDS = Object.freeze(CHARACTERS.map((c) => c.id));

/** @param {unknown} id @returns {boolean} */
export const isCharacterId = (id) => typeof id === "string" && CHARACTER_IDS.includes(id);

/** @param {string} id @returns {Readonly<Character>} */
function characterOf(id) {
  const c = CHARACTERS.find((x) => x.id === id);
  if (!c) throw new Error("unknown character");
  return c;
}

/** The whole prompt comes from the constants above; it takes no request input. @param {string} id */
export const buildCharacterPrompt = (id) => `${CHARACTER_STYLE} ${characterOf(id).description}`;

/** @param {string} id */
export const promptVersionOf = (id) => characterOf(id).promptVersion;

const MAX_VERSION = 1_000_000;

/**
 * The cache key component for a character: "nu-v3". Null for an unknown id or a version outside 1..1000000.
 * @param {{ id: unknown, version: unknown }} c @returns {string | null}
 */
export function characterCacheRef({ id, version }) {
  if (!isCharacterId(id)) return null;
  if (!Number.isInteger(version) || /** @type {number} */ (version) < 1) return null;
  if (/** @type {number} */ (version) > MAX_VERSION) return null;
  return `${id}-v${version}`;
}

/** Strict inverse of characterCacheRef. @param {unknown} ref @returns {{ id: string, version: number } | null} */
export function parseCharacterCacheRef(ref) {
  if (typeof ref !== "string") return null;
  const m = /^([a-z0-9]+)-v([1-9][0-9]*)$/.exec(ref);
  if (!m) return null;
  const out = { id: m[1], version: Number(m[2]) };
  return characterCacheRef(out) === ref ? out : null;
}
