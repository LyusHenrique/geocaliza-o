import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type GeoSearchResult = {
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    city?: string;
    state?: string;
    country?: string;
  };
};

type NominatimItem = {
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
};

function formatPhotonFeature(f: PhotonFeature): GeoSearchResult | null {
  const coords = f.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const [lon, lat] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const p = f.properties || {};
  const streetLine = p.street
    ? p.housenumber
      ? `${p.street}, ${p.housenumber}`
      : p.street
    : "";
  const primary = p.name || streetLine || p.district || p.city || "Destino";
  const parts = [
    streetLine && streetLine !== primary ? streetLine : "",
    p.district || p.suburb || "",
    p.city || "",
    p.state || "",
  ].filter(Boolean);

  return {
    name: primary,
    subtitle: parts.join(" · "),
    lat,
    lon,
  };
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 120);
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const latParam = Number(req.nextUrl.searchParams.get("lat"));
  const lonParam = Number(req.nextUrl.searchParams.get("lon"));
  const hasBias =
    Number.isFinite(latParam) &&
    Number.isFinite(lonParam) &&
    latParam >= -90 &&
    latParam <= 90 &&
    lonParam >= -180 &&
    lonParam <= 180;

  try {
    const photonUrl = new URL("https://photon.komoot.io/api/");
    photonUrl.searchParams.set("q", q);
    photonUrl.searchParams.set("limit", "6");
    if (hasBias) {
      photonUrl.searchParams.set("lat", String(latParam));
      photonUrl.searchParams.set("lon", String(lonParam));
    }

    const res = await fetch(photonUrl.toString(), {
      headers: { "User-Agent": "OndeEstouApp/1.0" },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });

    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] };
      const results = (data.features || [])
        .map(formatPhotonFeature)
        .filter((item): item is GeoSearchResult => item !== null);
      if (results.length > 0) {
        return NextResponse.json({ results });
      }
    }
  } catch {
    // Fallback to Nominatim below
  }

  try {
    const nomUrl = new URL("https://nominatim.openstreetmap.org/search");
    nomUrl.searchParams.set("format", "json");
    nomUrl.searchParams.set("limit", "6");
    nomUrl.searchParams.set("countrycodes", "br");
    nomUrl.searchParams.set("q", q);

    const res = await fetch(nomUrl.toString(), {
      headers: {
        "User-Agent": "OndeEstouApp/1.0",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });

    if (res.ok) {
      const rows = (await res.json()) as NominatimItem[];
      const results: GeoSearchResult[] = [];
      for (const row of rows) {
        const lat = Number(row.lat);
        const lon = Number(row.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const full = row.display_name || "";
        const pieces = full.split(",").map((s) => s.trim()).filter(Boolean);
        results.push({
          name: row.name || pieces[0] || "Destino",
          subtitle: pieces.slice(1, 4).join(" · "),
          lat,
          lon,
        });
      }
      return NextResponse.json({ results });
    }
  } catch {
    // Return empty on upstream failure
  }

  return NextResponse.json({ results: [] });
}
