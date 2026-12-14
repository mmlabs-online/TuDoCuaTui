import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Btn } from "@/components/Btn";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import {
  OCCASION_IDS,
  OCCASION_LABELS,
  isOccasionId,
  type OccasionId,
} from "@/constants/occasions";
import { normalizeOutfitColors, outfitColorChoices } from "@/constants/outfitColors";
import { characterLabel } from "@/constants/characters";
import { WEATHER_PLACES } from "@/constants/weather";
import type { AiCreditsClient } from "@/data/aiCredits";
import { AiSettingsError } from "@/data/aiSettings";
import type { AiOutfitSuggester, AiSuggestResult } from "@/data/aiOutfits";
import type { AiRenderClient } from "@/data/aiRender";
import { SEASON_TO_DB, type DbSeason } from "@/data/mappers";
import type { Weather, WeatherClient } from "@/data/weather";
import { aiAvailability } from "@/features/items/aiFill";
import { useAiLoad } from "@/features/items/useAiLoad";
import { ColorPicker } from "@/features/outfits/ColorPicker";
import { OutfitCard } from "@/features/outfits/OutfitCard";
import type { WearFn } from "@/features/outfits/wearOutfit";
import { OUTFITS_COPY as COPY, TRYON_COPY } from "@/features/outfits/copy";
import { AiStateNote } from "@/features/settings/AiStateNote";
import { CREDITS_COPY } from "@/features/settings/copy";
import {
  aiPoolSeed,
  candidatePool,
  presentColorIds,
  suggestOutfits,
  toAiOutfits,
  weatherKind,
} from "@/features/outfits/suggest";
import { TryOnPanel } from "@/features/outfits/TryOnPanel";
import {
  loadCharacter,
  offeredCharacters,
  pickCharacter,
  saveCharacter,
} from "@/features/outfits/tryOnPrefs";
import { useTryOnCharacters } from "@/features/outfits/useTryOn";
import { loadWeatherPlace, saveWeatherPlace } from "@/features/outfits/weatherPlace";
import type { Item } from "@/types/item";

/** Suggestions wait this long for the weather, then fall back to the season rules. */
export const WEATHER_WAIT_MS = 5000;

type WeatherStatus = "off" | "loading" | "ready" | "failed";

export function OutfitsModal({
  items,
  onClose,
  onOpenItem,
  weather,
  ai,
  wear,
}: {
  items: Item[];
  onClose: () => void;
  onOpenItem: (item: Item) => void;
  weather?: WeatherClient;
  /** The existing per-item wear call; enables "Mặc bộ này hôm nay" on every card. */
  wear?: WearFn;
  ai?: {
    credits: Pick<AiCreditsClient, "get">;
    outfits: AiOutfitSuggester;
    render?: AiRenderClient;
  };
}) {
  const [now] = useState(() => Date.now());
  const [seed, setSeed] = useState(() => now);
  const [avoid, setAvoid] = useState<string[]>([]);
  const [place, setPlace] = useState<string | null>(loadWeatherPlace);
  const [status, setStatus] = useState<WeatherStatus>(weather && place ? "loading" : "off");
  const [data, setData] = useState<Weather | null>(null);
  useEffect(() => {
    if (!weather || !place) {
      setStatus("off");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), WEATHER_WAIT_MS);
    });
    Promise.race([weather.today(place), timeout])
      .then(
        (w) => {
          if (cancelled) return;
          setData(w);
          setStatus("ready");
        },
        () => {
          if (!cancelled) setStatus("failed");
        },
      )
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [weather, place]);
  const w = status === "ready" ? (data ?? undefined) : undefined;
  const [occasion, setOccasion] = useState<OccasionId | undefined>(undefined);
  const [colorSel, setColorSel] = useState<string[]>([]);
  const colorChoices = useMemo(() => outfitColorChoices(presentColorIds(items)), [items]);
  // Effective selection: what is picked and still offered (a colour that vanished from the wardrobe is dropped).
  const colors = useMemo(
    () =>
      normalizeOutfitColors(
        colorSel,
        colorChoices.map((c) => c.id),
      ),
    [colorSel, colorChoices],
  );
  const colorsKey = colors.join(",");
  const { season, outfits, fallback, colorMiss } = useMemo(
    () => suggestOutfits(items, { now, seed, avoid, weather: w, occasion, colors }),
    [items, now, seed, avoid, w, occasion, colors],
  );

  const { load, retry: retryLoad, refresh } = useAiLoad(ai?.credits);
  const availability = aiAvailability(load, true, "suggest");
  const ready = !!ai && availability.kind === "ready";
  const costLabel = availability.kind === "ready" ? ` ${CREDITS_COPY.cost(availability.cost)}` : "";
  const suggester = ai?.outfits;
  const renderClient = ai?.render;
  const characters = useTryOnCharacters(renderClient);
  const [storedCharacter, setStoredCharacter] = useState(loadCharacter);
  const offered = offeredCharacters(characters.list);
  const characterId =
    characters.status === "loaded" ? pickCharacter(storedCharacter, characters.list) : null;
  const [busy, setBusy] = useState(0);
  const onBusy = useCallback((d: number) => setBusy((b) => b + d), []);
  const tryOn = (pieces: Item[]) =>
    renderClient && (
      <TryOnPanel
        client={renderClient}
        pieces={pieces}
        characterId={characterId}
        characterName={(characterId && characterLabel(characterId)) || ""}
        load={load}
        onSpent={refresh}
        onCreditsRetry={retryLoad}
        onBusy={onBusy}
      />
    );
  const [aiOn, setAiOn] = useState(false);
  const pool = useMemo(
    () =>
      candidatePool(items, {
        now,
        seed: aiPoolSeed(now, seed - now),
        weather: w,
        occasion,
        colors,
      }),
    [items, now, seed, w, occasion, colors],
  );
  const poolKey = pool.map((i) => i.id).join(",");
  const { cold, hot, rain } = weatherKind(w);
  const seasonId: DbSeason | undefined = SEASON_TO_DB[season];
  const eligible = !!seasonId && pool.length >= 2 && outfits.length > 0;
  const aiKey = [poolKey, seasonId, cold, hot, rain, occasion ?? "", colorsKey].join("|");
  const [aiOutcome, setAiOutcome] = useState<{
    key: string;
    result?: AiSuggestResult;
    error?: string;
  } | null>(null);
  // Stays active after the last credit is spent, so the result just paid for does not vanish.
  const aiActive = aiOn && (ready || aiOutcome !== null);
  // A tap waiting to be sent; the AI is called only from here (never from weather/place/seed changes).
  const [aiRequest, setAiRequest] = useState<{ avoid: string[] } | null>(null);
  const [aiPendingKey, setAiPendingKey] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aiLoading = aiActive && (aiRequest !== null || aiPendingKey !== null);
  const aiOutfits = useMemo(
    () => (aiOutcome?.result ? toAiOutfits(aiOutcome.result, items) : []),
    [aiOutcome, items],
  );
  const showAi = aiActive && aiOutfits.length > 0 && aiOutcome?.key === aiKey;
  const aiNote =
    aiActive && !aiLoading && aiOutcome?.key === aiKey && aiOutcome.error
      ? COPY.ai.note(aiOutcome.error)
      : null;
  const aiStale = aiActive && ready && !aiLoading && !!aiOutcome && aiOutcome.key !== aiKey;

  useEffect(() => {
    if (!aiRequest) return;
    if (!aiActive) {
      setAiRequest(null);
      return;
    }
    if (status === "loading") return;
    setAiRequest(null);
    if (!eligible || !suggester || !seasonId) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const requestedKey = aiKey;
    setAiPendingKey(requestedKey);
    suggester
      .suggest(
        {
          candidateIds: poolKey.split(","),
          season: seasonId,
          weather: { cold, hot, rain },
          avoidIds: aiRequest.avoid.slice(0, 40),
          ...(occasion ? { occasion } : {}),
          ...(colors.length ? { colors } : {}),
        },
        ac.signal,
      )
      .then(
        (result) => {
          if (ac.signal.aborted) return;
          setAiOutcome({ key: requestedKey, result });
          setAiPendingKey(null);
          refresh();
        },
        (e) => {
          if (ac.signal.aborted) return;
          setAiOutcome({
            key: requestedKey,
            error: e instanceof AiSettingsError ? e.code : "internal",
          });
          setAiPendingKey(null);
          refresh();
        },
      );
  }, [
    aiRequest,
    aiActive,
    status,
    eligible,
    suggester,
    seasonId,
    aiKey,
    poolKey,
    cold,
    hot,
    rain,
    occasion,
    colors,
  ]);
  useEffect(() => () => abortRef.current?.abort(), []);
  const placeName = WEATHER_PLACES.find((p) => p.id === place)?.name ?? "";
  const pickPlace = (id: string) => {
    const next = id || null;
    saveWeatherPlace(next);
    setPlace(next);
  };
  const shuffle = () => {
    const ruleIds = outfits.flatMap((o) => o.main.map((i) => i.id));
    setAvoid(ruleIds);
    if (aiActive && !ready) setAiOutcome(null);
    if (aiActive && ready) {
      setAiRequest({
        avoid: showAi ? aiOutfits.flatMap((o) => o.pieces.map((i) => i.id)) : ruleIds,
      });
    }
    setSeed((s) => s + 1);
  };

  const hasResults = status !== "loading" && outfits.length > 0;
  // Filters fold into a one-line summary while there are outfits to show; "Sửa bộ lọc" reopens them and they stay
  // open (also while the weather loads) until "Xong".
  const [filtersOpen, setFiltersOpen] = useState(false);
  const showFilters = filtersOpen || outfits.length === 0;
  const colorLabel = (id: string) => colorChoices.find((c) => c.id === id)?.label ?? id;
  const summary = COPY.filters.summary([
    occasion ? OCCASION_LABELS[occasion] : COPY.filters.anyOccasion,
    colors.length ? colors.map(colorLabel).join(", ") : COPY.colors.any,
    ...(weather ? [placeName || COPY.filters.noWeather] : []),
  ]);
  const balance = ai && load.state === "loaded" ? load.view.balance.total : null;

  // The character choice sits next to the render action it affects; the last choice is remembered per device.
  const renderPanel = (pieces: Item[], key: string) =>
    renderClient
      ? () => (
          <>
            {offered.length > 0 && characterId && (
              <fieldset className="outfit-occasion outfit-character" disabled={busy > 0}>
                <legend>{TRYON_COPY.picker.legend}</legend>
                {offered.map((c) => (
                  <label className="outfit-occasion-chip" key={c.id}>
                    <input
                      type="radio"
                      name={`outfit-character-${key}`}
                      value={c.id}
                      checked={characterId === c.id}
                      onChange={() => {
                        saveCharacter(c.id);
                        setStoredCharacter(c.id);
                      }}
                    />
                    <span>{characterLabel(c.id)}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {characters.status === "failed" && (
              <p className="outfit-render-note" role="alert">
                {TRYON_COPY.picker.failed}{" "}
                <button className="text-btn" onClick={characters.retry}>
                  {TRYON_COPY.retry}
                </button>
              </p>
            )}
            {characters.status === "loaded" && offered.length === 0 && (
              <p className="outfit-render-note">{TRYON_COPY.picker.none}</p>
            )}
            {tryOn(pieces)}
          </>
        )
      : undefined;

  return (
    <Modal onClose={onClose} className="modal-outfits">
      <div className="modal-header">
        <div>
          <p className="eyebrow">{COPY.eyebrow}</p>
          <h2>{COPY.title}</h2>
        </div>
        <div className="outfit-header-actions">
          {balance !== null && (
            <span className="outfit-balance" aria-live="polite">
              {COPY.credits.balance(balance)}
            </span>
          )}
          <button className="icon-btn" onClick={onClose} aria-label={COPY.close}>
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div className="outfit-body">
        {!showFilters ? (
          <div className="outfit-filter-summary">
            <span>
              <span className="sr-only">{COPY.filters.label}: </span>
              {summary}
            </span>
            <button
              type="button"
              className="text-btn outfit-filter-toggle"
              aria-expanded={false}
              aria-controls="outfit-filters"
              onClick={() => setFiltersOpen(true)}
            >
              {COPY.filters.edit}
            </button>
          </div>
        ) : (
          <div className="outfit-filters" id="outfit-filters">
            {weather && (
              <div className="outfit-weather">
                <span className="outfit-field-label" id="outfit-place-label">
                  {COPY.weather.label}
                </span>
                <label className={"filter-select outfit-place" + (place ? " has-value" : "")}>
                  <select
                    aria-labelledby="outfit-place-label"
                    value={place ?? ""}
                    onChange={(e) => pickPlace(e.target.value)}
                  >
                    <option value="">{COPY.weather.off}</option>
                    {WEATHER_PLACES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron" size={15} />
                </label>
              </div>
            )}
            <fieldset className="outfit-occasion">
              <legend>{COPY.occasion.label}</legend>
              {[undefined, ...OCCASION_IDS].map((id) => (
                <label className="outfit-occasion-chip" key={id ?? "any"}>
                  <input
                    type="radio"
                    name="outfit-occasion"
                    value={id ?? ""}
                    checked={occasion === id}
                    onChange={(e) =>
                      setOccasion(isOccasionId(e.target.value) ? e.target.value : undefined)
                    }
                  />
                  <span>{id ? OCCASION_LABELS[id] : COPY.occasion.any}</span>
                </label>
              ))}
            </fieldset>
            <ColorPicker
              choices={colorChoices}
              selected={colors}
              onChange={(next) =>
                setColorSel(
                  normalizeOutfitColors(
                    next,
                    colorChoices.map((c) => c.id),
                  ),
                )
              }
            />
            {outfits.length > 0 && (
              <button
                type="button"
                className="text-btn outfit-filter-toggle"
                aria-expanded={true}
                aria-controls="outfit-filters"
                onClick={() => setFiltersOpen(false)}
              >
                {COPY.filters.done}
              </button>
            )}
          </div>
        )}
        {status !== "loading" && outfits.length > 0 && (
          <div className="outfit-weather-line">
            <span className="outfit-badge">{COPY.heading(season, { cold, hot })}</span>
            {rain && <span className="outfit-badge outfit-badge--rain">{COPY.reasons.rain}</span>}
            {weather && status === "ready" && data && (
              <span>
                {COPY.weather.summary(placeName, data.minC, data.maxC, data.rainChance)}
                {" · "}
                <a href={COPY.weather.creditUrl} target="_blank" rel="noopener noreferrer">
                  {COPY.weather.credit}
                </a>
              </span>
            )}
            {weather && status === "failed" && <span>{COPY.weather.unavailable}</span>}
          </div>
        )}
        {!!ai && outfits.length > 0 && availability.kind !== "loading" && (
          <label className="outfit-occasion-chip outfit-ai-toggle">
            <input
              type="checkbox"
              role="switch"
              checked={aiOn}
              disabled={!ready && !aiOn}
              onChange={(e) => {
                setAiOn(e.target.checked);
                setAiOutcome(null);
                abortRef.current?.abort();
                setAiPendingKey(null);
                setAiRequest(e.target.checked ? { avoid: [] } : null);
              }}
            />
            <span>
              <span aria-hidden="true">{COPY.ai.icon}</span> {COPY.ai.toggle}
              {costLabel}
            </span>
          </label>
        )}
        {!!ai && outfits.length > 0 && !ready && (
          <AiStateNote availability={availability} onRetry={retryLoad} />
        )}
        {status === "loading" ? (
          <p className="outfit-season">{COPY.weather.loading}</p>
        ) : outfits.length === 0 ? (
          <div className="outfit-empty">
            <b>{COPY.empty.title}</b>
            <p>{COPY.empty.body}</p>
          </div>
        ) : (
          <>
            {fallback && (
              <p className="outfit-fallback-note">{COPY.fallbackNote(season, { cold, hot })}</p>
            )}
            {colorMiss && !showAi && <p className="outfit-fallback-note">{COPY.colors.noMatch}</p>}
            {aiActive && (
              <p className="outfit-ai-note" role="status">
                {aiLoading ? COPY.ai.loading : aiStale ? COPY.ai.stale : (aiNote ?? "")}
              </p>
            )}
            {aiStale && (
              <Btn kind="secondary" onClick={() => setAiRequest({ avoid: [] })}>
                {COPY.ai.run}
                {costLabel}
              </Btn>
            )}
            <div
              className={"outfit-list" + (aiLoading ? " outfit-list--loading" : "")}
              aria-busy={aiLoading}
            >
              {showAi
                ? aiOutfits.map((o, n) => (
                    <OutfitCard
                      key={"ai-" + o.pieces.map((i) => i.id).join("+")}
                      head={
                        <>
                          <span className="outfit-chip outfit-chip--ai">{COPY.ai.chip}</span>
                          <b>{COPY.outfitLabel(n + 1)}</b>
                        </>
                      }
                      reason={o.reason}
                      pieces={o.pieces}
                      onOpenItem={onOpenItem}
                      wear={wear}
                      renderPanel={renderPanel(o.pieces, "ai" + n)}
                    />
                  ))
                : outfits.map((outfit, n) => (
                    <OutfitCard
                      key={outfit.main.map((i) => i.id).join("+")}
                      head={
                        <>
                          <b>{COPY.outfitLabel(n + 1)}</b>
                          {outfit.reasons.map((r) => (
                            <span className="outfit-chip" key={r}>
                              {r === "season"
                                ? cold || hot
                                  ? COPY.reasons.seasonFit
                                  : COPY.reasons.season(season)
                                : COPY.reasons[r]}
                            </span>
                          ))}
                        </>
                      }
                      pieces={outfit.pieces}
                      onOpenItem={onOpenItem}
                      wear={wear}
                      renderPanel={renderPanel(outfit.pieces, "r" + n)}
                    />
                  ))}
            </div>
          </>
        )}
      </div>
      {hasResults && (
        <div className="modal-footer outfit-footer">
          {aiActive && !ready && <p className="outfit-footer-note">{COPY.credits.shortForAi}</p>}
          <Btn kind="primary" className="btn-plain" onClick={shuffle} disabled={aiLoading}>
            <Icon name="refresh" />
            {COPY.shuffle}
            {aiActive ? costLabel : ""}
          </Btn>
        </div>
      )}
    </Modal>
  );
}
