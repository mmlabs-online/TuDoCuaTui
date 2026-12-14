import { Icon } from "@/components/Icon";

export function FilterSelect({
  value,
  onChange,
  label,
  options,
  sort = false,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  options: readonly string[];
  sort?: boolean;
  className?: string;
}) {
  return (
    <label className={`filter-select ${className} ${value && !sort ? "has-value" : ""}`}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {/* A sort always has a value: it shows as "Sắp xếp: Mới thêm", with no empty choice. */}
        {!sort && <option value="">{label}</option>}
        {options.map((x) => (
          <option key={x} value={x}>
            {sort ? `${label}: ${x}` : x}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={15} />
    </label>
  );
}
