import { NextRequest, NextResponse } from "next/server";
import { recordLocationUpdate, resolveMusicInput, updateSessionMusic } from "@/lib/server";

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

    const clearMusic = body.clear_music === true || sp.get("clear_music") === "1";
    const musicTitle = body.music ?? body.music_title ?? body.track ?? sp.get("music") ?? sp.get("track");
    const musicArtist = body.artist ?? body.music_artist ?? sp.get("artist");
    const musicUrl = body.music_url ?? sp.get("music_url");
    const musicCover = body.music_cover ?? sp.get("music_cover");
    const hasMusicPayload = clearMusic || Boolean(musicTitle) || Boolean(musicUrl);

    const latitude = toFinite(body.latitude ?? body.lat ?? sp.get("lat"));
    const longitude = toFinite(body.longitude ?? body.lon ?? body.lng ?? sp.get("lon"));

    if (latitude === null || longitude === null) {
      if (hasMusicPayload) {
        const musicRes = await updateSessionMusic(sessionId, ownerToken, {
          title: musicTitle,
          artist: musicArtist,
          url: musicUrl,
          cover: musicCover,
          clear: clearMusic,
        });
        if (!musicRes) {
          return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
        }
        return NextResponse.json(musicRes);
      }
      return NextResponse.json({ error: "Latitude/longitude inválidas." }, { status: 400 });
    }

    const accuracy = toFinite(body.accuracy ?? body.acc ?? sp.get("acc"));
    const rawVel = toFinite(body.vel);
    const speed =
      rawVel !== null
        ? rawVel / 3.6
        : toFinite(body.speed ?? body.spd ?? sp.get("spd"));
    const heading = toFinite(body.heading ?? body.cog ?? sp.get("hdg"));
    const battery = toFinite(body.battery ?? body.batt ?? sp.get("batt"));

    let resolvedMusic: Awaited<ReturnType<typeof resolveMusicInput>> | null = null;
    if (hasMusicPayload && !clearMusic) {
      resolvedMusic = await resolveMusicInput({
        title: musicTitle,
        artist: musicArtist,
        url: musicUrl,
        cover: musicCover,
      });
    }

    const result = await recordLocationUpdate({
      sessionId,
      ownerToken,
      latitude,
      longitude,
      accuracy,
      speed,
      heading,
      battery,
      musicTitle: resolvedMusic?.title ?? null,
      musicArtist: resolvedMusic?.artist ?? null,
      musicUrl: resolvedMusic?.url ?? null,
      musicCover: resolvedMusic?.cover ?? null,
    });

    if (!result) {
      return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
    }

    if (clearMusic) {
      await updateSessionMusic(sessionId, ownerToken, { clear: true });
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
    if (!isValidUuid(sessionId) || !ownerToken) {
      return NextResponse.json({ error: "Parâmetros s e k são obrigatórios." }, { status: 400 });
    }

    const sp = req.nextUrl.searchParams;
    const clearMusic = sp.get("clear_music") === "1";
    const musicTitle = sp.get("music") ?? sp.get("track");
    const musicArtist = sp.get("artist");
    const musicUrl = sp.get("music_url");
    const musicCover = sp.get("music_cover");
    const hasMusicPayload = clearMusic || Boolean(musicTitle) || Boolean(musicUrl);

    const latitude = toFinite(sp.get("lat") ?? sp.get("latitude"));
    const longitude = toFinite(sp.get("lon") ?? sp.get("lng") ?? sp.get("longitude"));

    if (latitude === null || longitude === null) {
      if (hasMusicPayload) {
        const musicRes = await updateSessionMusic(sessionId, ownerToken, {
          title: musicTitle,
          artist: musicArtist,
          url: musicUrl,
          cover: musicCover,
          clear: clearMusic,
        });
        if (!musicRes) {
          return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
        }
        return NextResponse.json(musicRes);
      }
      return NextResponse.json({ error: "Parâmetros lat e lon são obrigatórios." }, { status: 400 });
    }

    let resolvedMusic: Awaited<ReturnType<typeof resolveMusicInput>> | null = null;
    if (hasMusicPayload && !clearMusic) {
      resolvedMusic = await resolveMusicInput({
        title: musicTitle,
        artist: musicArtist,
        url: musicUrl,
        cover: musicCover,
      });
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
      musicTitle: resolvedMusic?.title ?? null,
      musicArtist: resolvedMusic?.artist ?? null,
      musicUrl: resolvedMusic?.url ?? null,
      musicCover: resolvedMusic?.cover ?? null,
    });

    if (!result) {
      return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
    }

    if (clearMusic) {
      await updateSessionMusic(sessionId, ownerToken, { clear: true });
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
