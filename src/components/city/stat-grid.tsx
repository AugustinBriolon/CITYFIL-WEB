/** Big figures with their labels underneath, hairline-separated. Props only. */
export function StatGrid({
  stats,
  caption,
  footnote,
}: {
  stats: { label: string; value: string }[];
  caption: string;
  footnote?: string;
}) {
  return (
    <section aria-label={caption} className="flex flex-col gap-2">
      <dl
        className={`grid gap-px overflow-hidden rounded-2xl border border-border bg-border ${stats.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
      >
        {stats.map(({ label, value }) => (
          // Column-reverse: the figure reads first on screen, the label stays first for screen readers.
          <div key={label} className="flex flex-col-reverse justify-end gap-1 bg-space p-4">
            <dt className="text-xs leading-snug text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {footnote && <p className="text-xs text-muted-foreground">{footnote}</p>}
    </section>
  );
}
