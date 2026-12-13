import { totalStoreTaps, type StoreTapCount, type StoreTapSource } from "@/lib/store-tap";
import { formatWholeNumber } from "@/lib/format";

const SOURCE_LABELS: Record<StoreTapSource, string> = {
  landing: "Home page",
  signIn: "Sign-in",
  city: "City pages",
  route: "Route pages",
  routeGenerator: "Route generator",
  guide: "Guides",
  blog: "Blog",
  compare: "Compare",
};

/** Does the website send visitors to the App Store, and from which pages? (ADR 0061) */
export function StoreTapsPanel({ counts }: { counts: readonly StoreTapCount[] }) {
  const total = totalStoreTaps(counts);
  return (
    <section aria-labelledby="store-taps-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="store-taps-heading" className="text-lg font-semibold tracking-tight">
          App Store taps
        </h2>
        <p className="text-sm text-muted-foreground">
          Taps on the website&apos;s App Store button, in UTC days. A tap is not a download, and visitors without
          JavaScript are not counted.
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card/60">
        <table className="w-full text-sm tabular-nums">
          <thead className="border-b border-border text-[0.75rem] text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-normal">
                Page
              </th>
              <th scope="col" className="px-4 py-2 text-right font-normal">
                7 days
              </th>
              <th scope="col" className="px-4 py-2 text-right font-normal">
                28 days
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {counts.map((count) => (
              <tr key={count.source}>
                <th scope="row" className="px-4 py-2 text-left font-normal">
                  {SOURCE_LABELS[count.source as StoreTapSource] ?? count.source}
                </th>
                <td className="px-4 py-2 text-right">{formatWholeNumber(count.last7Days)}</td>
                <td className="px-4 py-2 text-right">{formatWholeNumber(count.last28Days)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <th scope="row" className="px-4 py-2 text-left font-semibold">
                All pages
              </th>
              <td className="px-4 py-2 text-right">{formatWholeNumber(total.last7Days)}</td>
              <td className="px-4 py-2 text-right">{formatWholeNumber(total.last28Days)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
