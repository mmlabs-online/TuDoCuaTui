import { MAX_OUTFIT_COLORS } from "@/constants/outfitColors";
import { colorMap } from "@/constants/wardrobe";
import { OUTFITS_COPY as COPY } from "@/features/outfits/copy";

/** Dominant colour chips next to the occasion (F-712.3): "Tự do" or up to 3 colours. Hidden when nothing is pickable. */
export function ColorPicker({
  choices,
  selected,
  onChange,
}: {
  choices: readonly { id: string; label: string }[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
}) {
  if (choices.length === 0) return null;
  const full = selected.length >= MAX_OUTFIT_COLORS;
  return (
    <fieldset className="outfit-occasion outfit-color">
      <legend>{COPY.colors.label}</legend>
      <label className="outfit-occasion-chip outfit-color-chip">
        <input type="checkbox" checked={selected.length === 0} onChange={() => onChange([])} />
        <span>{COPY.colors.any}</span>
      </label>
      {choices.map(({ id, label }) => {
        const on = selected.includes(id);
        return (
          <label className="outfit-occasion-chip outfit-color-chip" key={id}>
            <input
              type="checkbox"
              checked={on}
              disabled={!on && full}
              onChange={() => onChange(on ? selected.filter((c) => c !== id) : [...selected, id])}
            />
            <i
              className="outfit-color-swatch"
              aria-hidden="true"
              style={{ background: colorMap[label] }}
            />
            <span>{label}</span>
          </label>
        );
      })}
      <p className="outfit-color-hint" aria-live="polite">
        {full ? COPY.colors.full : COPY.colors.hint}
      </p>
    </fieldset>
  );
}
