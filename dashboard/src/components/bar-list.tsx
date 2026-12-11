// A ranked list with thin horizontal bars: one series, one color, the value
// written at the end of each row (the list doubles as its own table).
export function BarList({ items, empty }: { items: Array<{ label: string; value: number; hint?: string }>; empty: string }) {
  if (!items.length) return <p className="text-sm text-zinc-500 dark:text-zinc-400">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value));
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.label} title={i.hint}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{i.label}</span>
            <span className="font-semibold tabular-nums">{i.value}</span>
          </div>
          <div className="h-2 rounded-r bg-zinc-100 dark:bg-zinc-800">
            <div className="h-2 rounded-r bg-safe" style={{ width: `${Math.max(2, (i.value / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
