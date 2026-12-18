import { NextRequest, NextResponse } from "next/server";
import {
  getAppUrl,
  hashToken,
  newRecoveryCode,
  newToken,
  normalizeRecoveryCode,
  query,
  recordLocationUpdate,
  updateSessionDestination,
  updateSessionMusic,
  type DestinationInfo,
  type MusicInfo,
} from "@/lib/server";
import { isSpotifyConfigured, syncSpotifyForSession, type SpotifySessionRow } from "@/lib/spotify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.nextUrl.host;
  } catch {
    return false;
  }
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function parseExpiresAt(durationHours: unknown): string | null {
  if (durationHours === null || durationHours === undefined || durationHours === "") {
    return null;
  }
  const n = Number(durationHours);
  if (!Number.isFinite(n) || n <= 0) return null;
  const clamped = Math.min(n, 24 * 365 * 5);
  return new Date(Date.now() + clamped * 3600 * 1000).toISOString();
}

function sanitizeLabel(label: unknown): string {
  if (typeof label !== "string") return "Acompanhando meu caminho ❤️";
  const trimmed = label.trim().slice(0, 120);
  return trimmed || "Acompanhando meu caminho ❤️";
}

function buildUrls(appUrl: string, sessionId: string, ownerToken: string, viewerToken?: string) {
  return {
    viewerUrl: viewerToken ? `${appUrl}/acompanhar?t=${encodeURIComponent(viewerToken)}` : undefined,
    webhookUrl: `${appUrl}/api/webhook?s=${encodeURIComponent(sessionId)}&k=${encodeURIComponent(ownerToken)}`,
  };
}

function mapMusicRow(row: {
  music_title: string | null;
  music_artist: string | null;
  music_url: string | null;
  music_cover: string | null;
  music_updated_at: string | null;
}): MusicInfo | null {
  if (!row.music_title) return null;
  return {
    title: row.music_title,
    artist: row.music_artist,
    url: row.music_url,
    cover: row.music_cover,
    updatedAt: row.music_updated_at,
    isPlaying: true,
  };
}

function mapDestinationRow(row: {
  dest_name: string | null;
  dest_lat: number | null;
  dest_lon: number | null;
  route_geojson: [number, number][] | null;
  eta_seconds: number | null;
  remaining_meters: number | null;
}): DestinationInfo | null {
  if (row.dest_lat == null || row.dest_lon == null || !row.dest_name) return null;
  return {
    name: row.dest_name,
    lat: row.dest_lat,
    lon: row.dest_lon,
    route: Array.isArray(row.route_geojson) ? row.route_geojson : [],
    etaSeconds: row.eta_seconds,
    remainingMeters: row.remaining_meters,
  };
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return fail("Origem não autorizada.", 403);

  try {
    const body = await req.json();
    const action = body?.action;
    const appUrl = getAppUrl(req);

    if (action === "create") {
      const ownerToken = newToken();
      const viewerToken = newToken();
      const recoveryCode = newRecoveryCode();
      const label = sanitizeLabel(body.label);
      const expiresAt = parseExpiresAt(body.durationHours);

      const inserted = await query<{ id: string; expires_at: string | null; label: string }>(
        `INSERT INTO public.location_sessions
           (owner_hash, viewer_hash, recovery_hash, label, active, expires_at)
         VALUES ($1, $2, $3, $4, true, $5)
         RETURNING id, expires_at, label`,
        [
          hashToken(ownerToken),
          hashToken(viewerToken),
          hashToken(normalizeRecoveryCode(recoveryCode)),
          label,
          expiresAt,
        ]
      );

      const row = inserted.rows[0];
      if (!row?.id) throw new Error("Não foi possível criar a sessão.");

      const urls = buildUrls(appUrl, row.id, ownerToken, viewerToken);
      return NextResponse.json({
        sessionId: row.id,
        ownerToken,
        recoveryCode,
        viewerUrl: urls.viewerUrl,
        webhookUrl: urls.webhookUrl,
        expiresAt: row.expires_at,
        label: row.label,
        spotifyEnabled: isSpotifyConfigured(),
        spotifyConnected: false,
      });
    }

    if (action === "status") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const res = await query<
        SpotifySessionRow & {
          label: string;
          expires_at: string | null;
          last_seen_at: string | null;
          latitude: number | null;
          longitude: number | null;
          dest_name: string | null;
          dest_lat: number | null;
          dest_lon: number | null;
          route_geojson: [number, number][] | null;
          eta_seconds: number | null;
          remaining_meters: number | null;
          point_count: string;
        }
      >(
        `SELECT s.id, s.label, s.expires_at, s.last_seen_at, s.latitude, s.longitude,
                s.music_title, s.music_artist, s.music_url, s.music_cover, s.music_updated_at,
                s.spotify_refresh_token, s.spotify_access_token, s.spotify_token_expires_at,
                s.spotify_last_sync_at, s.spotify_playing,
                s.dest_name, s.dest_lat, s.dest_lon, s.route_geojson, s.eta_seconds, s.remaining_meters,
                (SELECT count(*) FROM public.location_points p WHERE p.session_id = s.id) AS point_count
           FROM public.location_sessions s
          WHERE s.id = $1::uuid
            AND s.owner_hash = $2
            AND s.active = true
            AND (s.expires_at IS NULL OR s.expires_at > now())
          LIMIT 1`,
        [sessionId, hashToken(ownerToken)]
      );
      const row = res.rows[0];
      if (!row) return fail("Sessão encerrada ou expirada.", 404);

      const music = row.spotify_refresh_token
        ? await syncSpotifyForSession(row, Boolean(body.forceSync))
        : mapMusicRow(row);

      const urls = buildUrls(appUrl, row.id, ownerToken);
      return NextResponse.json({
        valid: true,
        label: row.label,
        expiresAt: row.expires_at,
        lastSeenAt: row.last_seen_at,
        latitude: row.latitude,
        longitude: row.longitude,
        music,
        destination: mapDestinationRow(row),
        spotifyEnabled: isSpotifyConfigured(),
        spotifyConnected: Boolean(row.spotify_refresh_token),
        pointCount: Number(row.point_count || 0),
        webhookUrl: urls.webhookUrl,
      });
    }

    if (action === "recover") {
      const rawCode = typeof body.recoveryCode === "string" ? body.recoveryCode : "";
      const normalized = normalizeRecoveryCode(rawCode);
      if (normalized.length < 8) return fail("Código de recuperação inválido.", 400);

      const newOwnerToken = newToken();
      const updated = await query<{
        id: string;
        label: string;
        expires_at: string | null;
        last_seen_at: string | null;
        spotify_refresh_token: string | null;
      }>(
        `UPDATE public.location_sessions
            SET owner_hash = $2,
                updated_at = now()
          WHERE recovery_hash = $1
            AND active = true
            AND (expires_at IS NULL OR expires_at > now())
          RETURNING id, label, expires_at, last_seen_at, spotify_refresh_token`,
        [hashToken(normalized), hashToken(newOwnerToken)]
      );

      const row = updated.rows[0];
      if (!row) return fail("Código não encontrado, encerrado ou expirado.", 404);

      const urls = buildUrls(appUrl, row.id, newOwnerToken);
      return NextResponse.json({
        sessionId: row.id,
        ownerToken: newOwnerToken,
        label: row.label,
        expiresAt: row.expires_at,
        lastSeenAt: row.last_seen_at,
        spotifyEnabled: isSpotifyConfigured(),
        spotifyConnected: Boolean(row.spotify_refresh_token),
        webhookUrl: urls.webhookUrl,
      });
    }

    if (action === "rotate_viewer") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const nextViewerToken = newToken();
      const updated = await query<{ id: string }>(
        `UPDATE public.location_sessions
            SET viewer_hash = $3,
                updated_at = now()
          WHERE id = $1::uuid
            AND owner_hash = $2
            AND active = true
            AND (expires_at IS NULL OR expires_at > now())
          RETURNING id`,
        [sessionId, hashToken(ownerToken), hashToken(nextViewerToken)]
      );
      if (!updated.rows.length) return fail("Sessão inválida, encerrada ou expirada.", 403);
      const urls = buildUrls(appUrl, sessionId, ownerToken, nextViewerToken);
      return NextResponse.json({ viewerUrl: urls.viewerUrl });
    }

    if (action === "meta") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const hasLabel = typeof body.label === "string";
      const hasDuration = "durationHours" in body;
      if (!hasLabel && !hasDuration) return fail("Nada para atualizar.");

      const nextLabel = hasLabel ? sanitizeLabel(body.label) : null;
      const nextExpiresAt = hasDuration ? parseExpiresAt(body.durationHours) : undefined;

      const updated = await query<{ label: string; expires_at: string | null }>(
        `UPDATE public.location_sessions
            SET label = COALESCE($3, label),
                expires_at = CASE WHEN $4::boolean THEN $5::timestamptz ELSE expires_at END,
                updated_at = now()
          WHERE id = $1::uuid
            AND owner_hash = $2
            AND active = true
            AND (expires_at IS NULL OR expires_at > now())
          RETURNING label, expires_at`,
        [sessionId, hashToken(ownerToken), nextLabel, hasDuration, nextExpiresAt ?? null]
      );
      const row = updated.rows[0];
      if (!row) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json({ ok: true, label: row.label, expiresAt: row.expires_at });
    }

    if (action === "music") {
      const { sessionId, ownerToken, title, artist, url, cover, clear } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const result = await updateSessionMusic(sessionId, ownerToken, {
        title,
        artist,
        url,
        cover,
        clear: clear === true,
      });
      if (!result) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json(result);
    }

    if (action === "disconnect_spotify") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const res = await query<{ id: string }>(
        `UPDATE public.location_sessions
            SET spotify_refresh_token = NULL,
                spotify_access_token = NULL,
                spotify_token_expires_at = NULL,
                spotify_last_sync_at = NULL,
                spotify_playing = NULL,
                music_title = NULL,
                music_artist = NULL,
                music_url = NULL,
                music_cover = NULL,
                music_updated_at = NULL,
                updated_at = now()
          WHERE id = $1::uuid
            AND owner_hash = $2
            AND active = true
            AND (expires_at IS NULL OR expires_at > now())
          RETURNING id`,
        [sessionId, hashToken(ownerToken)]
      );
      if (!res.rows.length) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json({ ok: true });
    }

    if (action === "destination") {
      const { sessionId, ownerToken, name, lat, lon, route, etaSeconds, remainingMeters, clear } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.", 400);
      }
      const result = await updateSessionDestination(sessionId, ownerToken, {
        name,
        lat,
        lon,
        route,
        etaSeconds,
        remainingMeters,
        clear: clear === true,
      });
      if (!result) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json(result);
    }

    if (action === "update") {
      const {
        sessionId,
        ownerToken,
        latitude,
        longitude,
        accuracy,
        speed,
        heading,
        battery,
        charging,
        etaSeconds,
        remainingMeters,
        route,
      } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Dados de localização inválidos.");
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
        charging,
        etaSeconds,
        remainingMeters,
        route,
      });
      if (!result) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json(result);
    }

    if (action === "clear_trail") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.");
      }
      const owned = await query<{ id: string }>(
        `SELECT id FROM public.location_sessions
          WHERE id = $1::uuid AND owner_hash = $2 AND active = true LIMIT 1`,
        [sessionId, hashToken(ownerToken)]
      );
      if (!owned.rows.length) return fail("Sessão inválida ou encerrada.", 403);
      await query(`DELETE FROM public.location_points WHERE session_id = $1::uuid`, [sessionId]);
      return NextResponse.json({ ok: true });
    }

    if (action === "stop") {
      const { sessionId, ownerToken } = body;
      if (!isValidUuid(sessionId) || typeof ownerToken !== "string" || !ownerToken) {
        return fail("Sessão inválida.");
      }
      const stopped = await query<{ id: string }>(
        `UPDATE public.location_sessions
            SET active = false,
                latitude = NULL,
                longitude = NULL,
                accuracy = NULL,
                speed = NULL,
                heading = NULL,
                battery = NULL,
                charging = NULL,
                music_title = NULL,
                music_artist = NULL,
                music_url = NULL,
                music_cover = NULL,
                music_updated_at = NULL,
                spotify_refresh_token = NULL,
                spotify_access_token = NULL,
                spotify_token_expires_at = NULL,
                spotify_last_sync_at = NULL,
                spotify_playing = NULL,
                dest_name = NULL,
                dest_lat = NULL,
                dest_lon = NULL,
                route_geojson = NULL,
                eta_seconds = NULL,
                remaining_meters = NULL,
                updated_at = now()
          WHERE id = $1::uuid
            AND owner_hash = $2
            AND active = true
          RETURNING id`,
        [sessionId, hashToken(ownerToken)]
      );
      if (!stopped.rows.length) return fail("Não foi possível encerrar a sessão.", 403);
      await query(`DELETE FROM public.location_points WHERE session_id = $1::uuid`, [sessionId]);
      return NextResponse.json({ ok: true });
    }

    return fail("Ação desconhecida.");
  } catch (e) {
    console.error(e);
    return fail(e instanceof Error ? e.message : "Erro interno.", 500);
  }
}

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("t");
    if (!token) return fail("Link inválido.", 400);

    const res = await query<
      SpotifySessionRow & {
        label: string;
        latitude: number | null;
        longitude: number | null;
        accuracy: number | null;
        speed: number | null;
        heading: number | null;
        battery: number | null;
        charging: boolean | null;
        dest_name: string | null;
        dest_lat: number | null;
        dest_lon: number | null;
        route_geojson: [number, number][] | null;
        eta_seconds: number | null;
        remaining_meters: number | null;
        updated_at: string;
        last_seen_at: string | null;
        active: boolean;
        expires_at: string | null;
      }
    >(
      `SELECT id, label, latitude, longitude, accuracy, speed, heading,
              battery, charging, music_title, music_artist, music_url, music_cover, music_updated_at,
              spotify_refresh_token, spotify_access_token, spotify_token_expires_at,
              spotify_last_sync_at, spotify_playing,
              dest_name, dest_lat, dest_lon, route_geojson, eta_seconds, remaining_meters,
              updated_at, last_seen_at, active, expires_at
         FROM public.location_sessions
        WHERE viewer_hash = $1
        LIMIT 1`,
      [hashToken(token)]
    );

    const row = res.rows[0];
    if (
      !row ||
      !row.active ||
      (row.expires_at && new Date(row.expires_at).getTime() < Date.now())
    ) {
      return fail("Este compartilhamento foi encerrado ou expirou.", 404);
    }

    const music = row.spotify_refresh_token
      ? await syncSpotifyForSession(row)
      : mapMusicRow(row);
    const destination = mapDestinationRow(row);

    if (row.latitude == null || row.longitude == null) {
      return NextResponse.json({
        waiting: true,
        active: true,
        label: row.label,
        expires_at: row.expires_at,
        music,
        destination,
        trail: [],
      });
    }

    const trailRes = await query<{
      latitude: number;
      longitude: number;
      recorded_at: string;
    }>(
      `SELECT latitude, longitude, recorded_at
         FROM (
           SELECT latitude, longitude, recorded_at
             FROM public.location_points
            WHERE session_id = $1::uuid
            ORDER BY recorded_at DESC
            LIMIT 150
         ) recent
        ORDER BY recorded_at ASC`,
      [row.id]
    );

    return NextResponse.json({
      waiting: false,
      active: true,
      label: row.label,
      latitude: row.latitude,
      longitude: row.longitude,
      accuracy: row.accuracy,
      speed: row.speed,
      heading: row.heading,
      battery: row.battery,
      charging: row.charging,
      music,
      destination,
      updated_at: row.updated_at,
      last_seen_at: row.last_seen_at || row.updated_at,
      expires_at: row.expires_at,
      trail: trailRes.rows.map((p) => [p.latitude, p.longitude] as [number, number]),
    });
  } catch (e) {
    console.error(e);
    return fail("Não foi possível consultar a localização.", 500);
  }
}
