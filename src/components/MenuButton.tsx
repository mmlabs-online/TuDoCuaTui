import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type MenuEntry = { label: string; icon?: ReactNode; onSelect: () => void };

/**
 * A button that opens a short list of secondary actions (WAI-ARIA menu button): Enter/Space/↓ open it on the first
 * entry, ↑/↓/Home/End move, Escape or Tab close it and return focus, a click outside closes it.
 */
export function MenuButton({
  label,
  icon,
  entries,
}: {
  label: string;
  icon: ReactNode;
  entries: MenuEntry[];
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = () => [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") close(false);
  };

  if (entries.length === 0) return null;
  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="icon-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon}
      </button>
      {open && (
        <div className="menu-popup" role="menu" id={id} aria-label={label} onKeyDown={onMenuKey}>
          {entries.map((x) => (
            <button
              key={x.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              onClick={() => {
                close();
                x.onSelect();
              }}
            >
              {x.icon}
              <span>{x.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
