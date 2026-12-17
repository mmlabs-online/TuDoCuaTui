// @ts-check
// Provider HTTP status (and, for Gemini, an allowlisted google.rpc reason) -> AiErrorCode.

/** @param {number} status @returns {"invalid_key" | "key_forbidden" | "model_unavailable" | "provider_rate_limited" | "provider_unavailable" | "internal"} */
export function mapClaudeError(status) {
  switch (status) {
    case 401:
      return "invalid_key";
    case 403:
      return "key_forbidden";
    case 404:
      return "model_unavailable";
    case 429:
      return "provider_rate_limited";
    // 400: our request was wrong, an app-side code that never falls back (D62(4)).
    case 400:
      return "internal";
    // 529: Anthropic overloaded and not billed; a fallback code that releases the spend estimate.
    case 529:
      return "provider_rate_limited";
    default:
      return "provider_unavailable";
  }
}

const GEMINI_REASONS = new Set([
  "API_KEY_INVALID",
  "API_KEY_SERVICE_BLOCKED",
  "SERVICE_DISABLED",
  "API_KEY_IP_ADDRESS_BLOCKED",
  "API_KEY_HTTP_REFERRER_BLOCKED",
]);
const GEMINI_STATUSES = new Set(["FAILED_PRECONDITION"]);

/**
 * Allowlisted reason from a Google error body: the first google.rpc.ErrorInfo detail decides; otherwise the rpc
 * status. Never reads `message`; never throws. Anything unknown is "other".
 * @param {unknown} body
 * @returns {string}
 */
export function geminiReasonOf(body) {
  const error = /** @type {any} */ (body)?.error;
  if (typeof error !== "object" || error === null) return "other";
  if (Array.isArray(error.details)) {
    const info = error.details.find(
      (/** @type {any} */ d) =>
        typeof d?.["@type"] === "string" && d["@type"].endsWith("google.rpc.ErrorInfo"),
    );
    if (info) {
      return typeof info.reason === "string" && GEMINI_REASONS.has(info.reason)
        ? info.reason
        : "other";
    }
  }
  return typeof error.status === "string" && GEMINI_STATUSES.has(error.status)
    ? error.status
    : "other";
}

/** @param {number} status @param {string} reason @returns {ReturnType<typeof mapClaudeError>} */
export function mapGeminiError(status, reason) {
  switch (status) {
    case 400:
      if (reason === "API_KEY_INVALID") return "invalid_key";
      return reason === "FAILED_PRECONDITION" || GEMINI_REASONS.has(reason)
        ? "key_forbidden"
        : "internal";
    case 401:
      return "invalid_key";
    case 403:
      return "key_forbidden";
    case 404:
      return "model_unavailable";
    case 429:
      return "provider_rate_limited";
    default:
      return "provider_unavailable";
  }
}

const OPENAI_CODES = new Set(["insufficient_quota"]);

/**
 * Allowlisted `error.code` from an OpenAI error body. Never reads `message`; never throws. Unknown is "other".
 * @param {unknown} body
 * @returns {string}
 */
export function openAiErrorCodeOf(body) {
  const code = /** @type {any} */ (body)?.error?.code;
  return typeof code === "string" && OPENAI_CODES.has(code) ? code : "other";
}

/**
 * A 429 with insufficient_quota is a reached console cap or billing limit that only the owner can fix, so it is
 * key_forbidden, not a retryable rate limit (F-711.2 A6).
 * @param {number} status @param {string} code
 * @returns {Exclude<ReturnType<typeof mapClaudeError>, "internal">}
 */
export function mapOpenAiError(status, code) {
  if (status === 429 && code === "insufficient_quota") return "key_forbidden";
  // OpenAI keeps its pre-T-037 mapping: 400 and 529 stay provider_unavailable.
  if (status === 400 || status === 529) return "provider_unavailable";
  return /** @type {Exclude<ReturnType<typeof mapClaudeError>, "internal">} */ (
    mapClaudeError(status)
  );
}
