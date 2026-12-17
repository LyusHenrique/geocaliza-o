import { NextRequest, NextResponse } from "next/server";
import { recordLocationUpdate } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function toFinite(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function extractCredentials(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get("s") || "";
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  const ownerToken = req.nextUrl.searchParams.get("k") || bearer;
  return { sessionId, ownerToken };
}

export async function POST(req: NextRequest) {
  try {
    const { sessionId, ownerToken } = extractCredentials(req);
    if (!isValidUuid(sessionId) || !ownerToken) {
      return NextResponse.json({ error: "Credenciais ausentes ou inválidas." }, { status: 400 });
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    // OwnTracks sends non-location events (_type: status, cmd, etc.) - ack cleanly
    if (typeof body._type === "string" && body._type !== "location") {
      return NextResponse.json([]);
    }

    const isOwnTracks = body._type === "location";
    const sp = req.nextUrl.searchParams;

    const latitude = toFinite(body.latitude ?? body.lat ?? sp.get("lat"));
    const longitude = toFinite(body.longitude ?? body.lon ?? body.lng ?? sp.get("lon"));
    if (latitude === null || longitude === null) {
      return NextResponse.json({ error: "Latitude/longitude inválidas." }, { status: 400 });
    }

    const accuracy = toFinite(body.accuracy ?? body.acc ?? sp.get("acc"));
    // OwnTracks `vel` is in km/h -> convert to m/s; generic `speed`/`spd` is m/s
    const rawVel = toFinite(body.vel);
    const speed =
      rawVel !== null
        ? rawVel / 3.6
        : toFinite(body.speed ?? body.spd ?? sp.get("spd"));
    const heading = toFinite(body.heading ?? body.cog ?? sp.get("hdg"));
    const battery = toFinite(body.battery ?? body.batt ?? sp.get("batt"));

    const result = await recordLocationUpdate({
      sessionId,
      ownerToken,
      latitude,
      longitude,
      accuracy,
      speed,
      heading,
      battery,
    });

    if (!result) {
      return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
    }

    return NextResponse.json(isOwnTracks ? [] : result);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Erro ao processar webhook." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const { sessionId, ownerToken } = extractCredentials(req);
    const sp = req.nextUrl.searchParams;
    const latitude = toFinite(sp.get("lat") ?? sp.get("latitude"));
    const longitude = toFinite(sp.get("lon") ?? sp.get("lng") ?? sp.get("longitude"));

    if (!isValidUuid(sessionId) || !ownerToken || latitude === null || longitude === null) {
      return NextResponse.json({ error: "Parâmetros s, k, lat e lon são obrigatórios." }, { status: 400 });
    }

    const result = await recordLocationUpdate({
      sessionId,
      ownerToken,
      latitude,
      longitude,
      accuracy: toFinite(sp.get("acc") ?? sp.get("accuracy")),
      speed: toFinite(sp.get("spd") ?? sp.get("speed")),
      heading: toFinite(sp.get("hdg") ?? sp.get("heading")),
      battery: toFinite(sp.get("batt") ?? sp.get("battery")),
    });

    if (!result) {
      return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
    }
    return NextResponse.json(result);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Erro ao processar webhook." },
      { status: 500 }
    );
  }
}
