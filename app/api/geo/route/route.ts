import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type OsrmStep = {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: {
    type?: string;
    modifier?: string;
    exit?: number;
    location?: [number, number];
  };
};

function translateModifier(mod?: string): string {
  switch (mod) {
    case "left":
      return "à esquerda";
    case "right":
      return "à direita";
    case "slight left":
      return "levemente à esquerda";
    case "slight right":
      return "levemente à direita";
    case "sharp left":
      return "fechando à esquerda";
    case "sharp right":
      return "fechando à direita";
    case "uturn":
      return "fazendo retorno";
    case "straight":
    default:
      return "em frente";
  }
}

function buildInstruction(step: OsrmStep): string {
  const type = step.maneuver?.type || "";
  const mod = step.maneuver?.modifier;
  const street = (step.name || "").trim();
  const onStreet = street ? ` na ${street}` : "";
  const ontoStreet = street ? ` para ${street}` : "";

  if (type === "depart") {
    return street ? `Siga por ${street}` : "Siga pela rota";
  }
  if (type === "arrive") {
    return street ? `Você chegou ao destino (${street})` : "Você chegou ao destino";
  }
  if (type === "roundabout" || type === "rotary") {
    const exit = step.maneuver?.exit;
    const exitText = exit ? `pegue a ${exit}ª saída` : "siga pela rotatória";
    return `Na rotatória, ${exitText}${ontoStreet}`;
  }
  if (type === "fork") {
    return `Mantenha-se ${translateModifier(mod)}${ontoStreet}`;
  }
  if (type === "merge") {
    return `Entre ${translateModifier(mod)}${onStreet}`;
  }
  if (type === "off ramp" || type === "on ramp") {
    return `Pegue o acesso ${translateModifier(mod)}${ontoStreet}`;
  }
  if (type === "end of road") {
    if (mod === "uturn") return `Faça o retorno${onStreet}`;
    return `No fim da via, vire ${translateModifier(mod)}${ontoStreet}`;
  }
  if (type === "continue" || type === "new name") {
    if (mod && mod !== "straight") {
      return `Vire ${translateModifier(mod)}${ontoStreet}`;
    }
    return street ? `Continue por ${street}` : "Continue em frente";
  }
  if (mod === "uturn") {
    return `Faça o retorno${ontoStreet}`;
  }
  if (mod === "straight") {
    return street ? `Siga em frente por ${street}` : "Siga em frente";
  }
  return `Vire ${translateModifier(mod)}${ontoStreet}`;
}

function downsamplePolyline(coords: [number, number][], maxPoints = 240): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const out: [number, number][] = [];
  const step = (coords.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const fromLat = Number(sp.get("fromLat"));
  const fromLon = Number(sp.get("fromLon"));
  const toLat = Number(sp.get("toLat"));
  const toLon = Number(sp.get("toLon"));
  const profile = sp.get("profile") === "foot" ? "foot" : "driving";

  if (
    ![fromLat, fromLon, toLat, toLon].every((n) => Number.isFinite(n)) ||
    fromLat < -90 ||
    fromLat > 90 ||
    toLat < -90 ||
    toLat > 90 ||
    fromLon < -180 ||
    fromLon > 180 ||
    toLon < -180 ||
    toLon > 180
  ) {
    return NextResponse.json({ error: "Coordenadas inválidas." }, { status: 400 });
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/${profile}/${fromLon},${fromLat};${toLon},${toLat}?overview=simplified&geometries=geojson&steps=true`;
    const res = await fetch(url, {
      headers: { "User-Agent": "OndeEstouApp/1.0" },
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({ error: "Serviço de rotas indisponível." }, { status: 502 });
    }

    const data = (await res.json()) as {
      code?: string;
      routes?: {
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: [number, number][] };
        legs?: { steps?: OsrmStep[] }[];
      }[];
    };

    const route = data.routes?.[0];
    if (!route || !route.geometry?.coordinates?.length) {
      return NextResponse.json(
        { error: "Não foi possível traçar rota até este destino." },
        { status: 404 }
      );
    }

    const rawPolyline: [number, number][] = route.geometry.coordinates.map(([lon, lat]) => [
      lat,
      lon,
    ]);
    const polyline = downsamplePolyline(rawPolyline, 240);

    const rawSteps = route.legs?.[0]?.steps || [];
    const steps = rawSteps
      .map((s) => {
        const loc = s.maneuver?.location;
        if (!loc || loc.length < 2) return null;
        return {
          instruction: buildInstruction(s),
          street: (s.name || "").trim(),
          distance: Math.round(s.distance || 0),
          duration: Math.round(s.duration || 0),
          type: s.maneuver?.type || "turn",
          modifier: s.maneuver?.modifier || "straight",
          lat: loc[1],
          lon: loc[0],
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null);

    return NextResponse.json({
      distanceMeters: Math.round(route.distance || 0),
      durationSeconds: Math.round(route.duration || 0),
      polyline,
      steps,
    });
  } catch {
    return NextResponse.json({ error: "Tempo esgotado ao calcular rota." }, { status: 504 });
  }
}
