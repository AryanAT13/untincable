/**
 * Bars are plain elements sized by percentage. Colours come from the validated
 * palette below and are only ever applied to data marks; all text uses the
 * application's own ink tokens. The app declares a light colour scheme
 * throughout, so the chart follows it rather than shipping a half-built dark mode.
 */
const SERIES = '#2a78d6';
const CRITICAL = '#d03b3b';

// Ordinal ramp: one hue, monotone light to dark, light end clears the surface.
const AGE_RAMP = ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab'];

export function LegendItem({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: colour }} />
      {label}
    </span>
  );
}

export const seriesColour = SERIES;
export const criticalColour = CRITICAL;

/** Two-part bar: work still inside its deadline, and work past it. */
export function SplitBar({
  label,
  within,
  overdue,
  max,
}: {
  label: string;
  within: number;
  overdue: number;
  max: number;
}) {
  const total = within + overdue;
  const scale = (value: number) => (max === 0 ? 0 : (value / max) * 100);
  const segments = [
    { value: within, colour: SERIES, name: 'within deadline' },
    { value: overdue, colour: CRITICAL, name: 'overdue' },
  ].filter((segment) => segment.value > 0);

  return (
    <div className="grid grid-cols-[6.5rem_1fr_2rem] items-center gap-2 sm:grid-cols-[9rem_1fr_3rem] sm:gap-3">
      <span className="truncate text-xs text-slate-600" title={label}>
        {label}
      </span>

      <div
        className="flex h-2.5 items-stretch gap-[2px]"
        role="img"
        aria-label={`${label}: ${total} complaints, ${overdue} overdue`}
      >
        {segments.map((segment, index) => (
          <div
            key={segment.name}
            title={`${segment.value} ${segment.name}`}
            style={{
              width: `${scale(segment.value)}%`,
              backgroundColor: segment.colour,
              borderTopRightRadius: index === segments.length - 1 ? 4 : 0,
              borderBottomRightRadius: index === segments.length - 1 ? 4 : 0,
            }}
          />
        ))}
      </div>

      <span className="text-right text-xs tabular-nums text-slate-900">{total}</span>
    </div>
  );
}

/** Ordered buckets, so the ramp darkens with age. */
export function AgeBar({
  label,
  value,
  max,
  index,
}: {
  label: string;
  value: number;
  max: number;
  index: number;
}) {
  return (
    <div className="grid grid-cols-[5rem_1fr_2rem] items-center gap-2 sm:gap-3">
      <span className="text-xs text-slate-600">{label}</span>
      <div className="flex h-2.5">
        <div
          role="img"
          aria-label={`${label}: ${value} open complaints`}
          title={`${value} open`}
          style={{
            width: `${max === 0 ? 0 : (value / max) * 100}%`,
            backgroundColor: AGE_RAMP[Math.min(index, AGE_RAMP.length - 1)],
            borderTopRightRadius: 4,
            borderBottomRightRadius: 4,
          }}
        />
      </div>
      <span className="text-right text-xs tabular-nums text-slate-900">{value}</span>
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'critical';
}) {
  // A status colour has to mean something. Nothing overdue is not a critical
  // state, so the tile only takes the critical tone when the count is non-zero.
  const critical = tone === 'critical' && value !== 0;

  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <p className="text-xs text-slate-500">{label}</p>
      <p
        className="mt-0.5 text-2xl font-semibold text-slate-900"
        style={critical ? { color: CRITICAL } : undefined}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
