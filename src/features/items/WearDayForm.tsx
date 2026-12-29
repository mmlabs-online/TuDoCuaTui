import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { Btn } from "@/components/Btn";
import { toDateOnly } from "@/features/import-export/csv/serialize";
import { EDITOR_COPY } from "./copy";
import { wearDayError, yesterday, type WearDayError } from "./wearDay";

const vnToday = () => toDateOnly(new Date().toISOString());

/** Date input + "Ghi nhận" for a wear on an earlier day. */
export function WearDayForm({
  id,
  onSubmit,
  onClose,
}: {
  id: string;
  onSubmit: (day: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [day, setDay] = useState(() => yesterday(vnToday()));
  const [error, setError] = useState<WearDayError | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    const problem = wearDayError(day, vnToday());
    setError(problem);
    if (problem) return;
    sending.current = true;
    setBusy(true);
    try {
      await onSubmit(day);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  // Modal closes on Escape through a window listener: keep the key inside the form.
  const keyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose();
  };

  return (
    <form id={id} className="wear-day" noValidate onSubmit={submit} onKeyDown={keyDown}>
      <label htmlFor={`${id}-input`}>{EDITOR_COPY.wear.dayLabel}</label>
      <input
        ref={input}
        id={`${id}-input`}
        type="date"
        value={day}
        max={vnToday()}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => {
          setDay(e.target.value);
          setError(null);
        }}
      />
      <Btn kind="primary" className="btn-plain" type="submit" aria-disabled={busy}>
        {busy ? EDITOR_COPY.wear.confirmingDay : EDITOR_COPY.wear.confirmDay}
      </Btn>
      {error && (
        <p id={`${id}-error`} role="alert">
          {EDITOR_COPY.wear[error]}
        </p>
      )}
    </form>
  );
}
