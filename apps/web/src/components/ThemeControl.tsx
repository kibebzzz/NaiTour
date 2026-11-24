import type { ThemePreference } from "../theme.ts";

export default function ThemeControl({
  preference,
  onChange,
  className = "",
  compact = false,
}: {
  preference: ThemePreference;
  onChange: (preference: ThemePreference) => void;
  className?: string;
  compact?: boolean;
}) {
  return (
    <label className={`flex shrink-0 items-center gap-1.5 ${className}`}>
      <span className={compact ? "sr-only" : "text-xs font-semibold text-stone-600"}>Theme</span>
      <select
        aria-label="Color theme"
        className="min-h-10 min-w-20 rounded-lg border border-stone-300 bg-white px-2 py-2 text-sm font-semibold text-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
        onChange={(event) => onChange(event.currentTarget.value as ThemePreference)}
        value={preference}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
