import { OgBrand } from "@/components/brand/og-brand";
import { count, kilometres } from "@/components/city/city-copy";
import { renderOgImage } from "@/lib/og/render-og-image";
import { loadCityPage, type CityPageData } from "@/server/cities/public-city-pages";

export const revalidate = 86400;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Les rues de la ville en chiffres, par Cityfil";

export async function generateStaticParams() {
  return [];
}

/** The card chat apps and search show for a city page: its name and its street figures. */
export default async function CityOpenGraphImage({ params }: { params: Promise<{ ville: string }> }) {
  const data = await loadCityPage((await params).ville);
  return renderOgImage(<CityCard data={data} />, () => <CityCard data={null} />, size);
}

function CityCard({ data }: { data: CityPageData | null }) {
  const figures = data
    ? [
        { value: `${kilometres(data.city.streetLengthMeters)} km`, label: "de rues" },
        { value: count(data.city.streetCount), label: "rues" },
        { value: `≈ ${count(data.runsToFinish)}`, label: "sorties de 10 km" },
      ]
    : [];
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        backgroundColor: "#0c0e18",
        backgroundImage: "radial-gradient(circle at 78% 18%, rgba(255,138,76,0.28), rgba(12,14,24,0) 48%)",
      }}
    >
      <OgBrand />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 28, color: "#ff8a4c", letterSpacing: 4, textTransform: "uppercase" }}>Courir à</div>
        <div style={{ marginTop: 12, fontSize: 84, fontWeight: 600, color: "#f5f3ee", letterSpacing: -2 }}>
          {data?.city.name ?? "ta ville"}
        </div>
      </div>
      <div style={{ display: "flex", gap: 64 }}>
        {figures.map(({ value, label }) => (
          <div key={label} style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 56, fontWeight: 600, color: "#f5f3ee" }}>{value}</div>
            <div style={{ fontSize: 28, color: "#a9a6ad" }}>{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
