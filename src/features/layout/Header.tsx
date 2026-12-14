import { Btn } from "@/components/Btn";
import { Icon } from "@/components/Icon";
import { MenuButton, type MenuEntry } from "@/components/MenuButton";
import { ADMIN_COPY } from "@/features/admin/copy";
import { LAYOUT_COPY } from "@/features/layout/copy";
import { SETTINGS_COPY } from "@/features/settings/copy";

export function Header({
  count,
  dark,
  onToggleDark,
  onImport,
  onExport,
  onAdd,
  onSettings,
  onAdmin,
  onSignOut,
}: {
  count: number;
  dark: boolean;
  onToggleDark: () => void;
  onImport: () => void;
  onExport: () => void;
  onAdd: () => void;
  onSettings?: () => void;
  onAdmin?: () => void;
  onSignOut?: () => void;
}) {
  // Rarely used actions live in one secondary menu; "Thêm món đồ" stays the one primary action.
  const more: MenuEntry[] = [
    { label: LAYOUT_COPY.import, icon: <Icon name="import" />, onSelect: onImport },
    { label: LAYOUT_COPY.export, icon: <Icon name="export" />, onSelect: onExport },
    ...(onAdmin
      ? [{ label: ADMIN_COPY.open, icon: <Icon name="settings" />, onSelect: onAdmin }]
      : []),
  ];
  return (
    <header className="topbar">
      <div className="brandmark">
        <span className="brand-icon">
          <Icon name="shirt" size={21} />
        </span>
        <div>
          <b>Tủ đồ</b>
          <span>{count} món</span>
        </div>
      </div>
      <div className="header-actions">
        <button className="icon-btn" onClick={onToggleDark} aria-label="Đổi giao diện">
          <Icon name={dark ? "sun" : "moon"} />
        </button>
        {onSettings && (
          <button className="icon-btn" onClick={onSettings} aria-label={SETTINGS_COPY.open}>
            <Icon name="ai" />
          </button>
        )}
        {onSignOut && (
          <button className="icon-btn" onClick={onSignOut} aria-label={LAYOUT_COPY.signOut}>
            <Icon name="logout" />
          </button>
        )}
        <MenuButton label={LAYOUT_COPY.more} icon={<Icon name="more" />} entries={more} />
        <Btn kind="primary" onClick={onAdd} aria-label={LAYOUT_COPY.addItem}>
          <Icon name="plus" /> <span>{LAYOUT_COPY.addItem}</span>
        </Btn>
      </div>
    </header>
  );
}
