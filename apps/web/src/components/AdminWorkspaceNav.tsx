type Props = { activePath: string; onNavigate: (path: string) => void };

const sections = [
  { label: "Overview", href: "/admin", available: true },
  { label: "Guide Applications", href: "/admin/guides", available: true },
  { label: "Guide Services", href: "/admin/services", available: true },
  { label: "Tourism Management", href: "/admin/tourism", available: true },
  { label: "Users", href: "/admin/users", available: true },
  { label: "Bookings & Payments", href: "/admin/oversight", available: true },
] as const;

export default function AdminWorkspaceNav({ activePath, onNavigate }: Props) {
  return (
    <nav
      aria-label="Administrator dashboard sections"
      className="naitour-glass-panel mt-7 grid grid-cols-2 gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm dark:border-stone-700 dark:bg-stone-900 sm:grid-cols-3 xl:grid-cols-6"
    >
      {sections.map(({ label, href, available }) => {
        const active = href === activePath;
        return (
          <button
            aria-current={active ? "page" : undefined}
            className={`min-h-12 rounded-xl px-3 py-2 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 ${active ? "bg-teal-800 text-white" : available ? "text-stone-800 hover:bg-teal-50 hover:text-teal-900 dark:text-stone-100 dark:hover:bg-stone-800" : "cursor-not-allowed bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"}`}
            disabled={!available}
            key={label}
            onClick={() => href && onNavigate(href)}
            type="button"
          >
            <span className="block">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
