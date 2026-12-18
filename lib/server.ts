import { createHash, randomBytes } from "crypto";
import type { NextRequest } from "next/server";
import { Pool, type QueryResultRow } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __ondeEstouPool: Pool | undefined;
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type MusicInfo = {
  title: string;
  artist: string | null;
  url: string | null;
  cover: string | null;
  updatedAt: string | null;
  isPlaying?: boolean;
};

export type DestinationInfo = {
  name: string;
  lat: number;
  lon: number;
  route: [number, number][];
  etaSeconds: number | null;
  remainingMeters: number | null;
};

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function newRecoveryCode(): string {
  const bytes = randomBytes(12);
  let raw = "";
  for (let i = 0; i < 12; i++) {
    raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável ${name} não configurada.`);
  return value;
}

export function getAppUrl(req: NextRequest): string {
  const base = process.env.APP_URL || process.env.URL || req.nextUrl.origin;
  return base.replace(/\/$/, "");
}

function getSslConfig(): false | { rejectUnauthorized: boolean } {
  const mode = (process.env.DATABASE_SSL || "prefer-no-verify").toLowerCase();
  if (mode === "false" || mode === "disable" || mode === "off") return false;
  if (mode === "require" || mode === "verify-full") return { rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}

function getPool(): Pool {
  if (!globalThis.__ondeEstouPool) {
    globalThis.__ondeEstouPool = new Pool({
      connectionString: env("DATABASE_URL"),
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
      ssl: getSslConfig(),
    });
  }
  return globalThis.__ondeEstouPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
) {
  return getPool().query<T>(text, params);
}

export function sanitizeHttpUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function sanitizeText(v: unknown, maxLen: number): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim().slice(0, maxLen);
  return trimmed || null;
}

export async function resolveMusicInput(input: {
  title?: unknown;
  artist?: unknown;
  url?: unknown;
  cover?: unknown;
}): Promise<{
  title: string | null;
  artist: string | null;
  url: string | null;
  cover: string | null;
}> {
  let title = sanitizeText(input.title, 140);
  let artist = sanitizeText(input.artist, 100);
  let url = sanitizeHttpUrl(input.url);
  let cover = sanitizeHttpUrl(input.cover);

  if (!url && title && /^https?:\/\//i.test(title)) {
    const maybeUrl = sanitizeHttpUrl(title);
    if (maybeUrl) {
      url = maybeUrl;
      title = null;
    }
  }

  if (url && (!title || !cover)) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      let oembedEndpoint: string | null = null;
      if (host === "open.spotify.com" || host.endsWith(".spotify.com")) {
        oembedEndpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
      } else if (
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtu.be"
      ) {
        oembedEndpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`;
      }

      if (oembedEndpoint) {
        const res = await fetch(oembedEndpoint, {
          signal: AbortSignal.timeout(3000),
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          if (!title && typeof data.title === "string") {
            title = sanitizeText(data.title, 140);
          }
          if (!artist && typeof data.author_name === "string") {
            artist = sanitizeText(data.author_name, 100);
          }
          if (!cover && typeof data.thumbnail_url === "string") {
            cover = sanitizeHttpUrl(data.thumbnail_url);
          }
        }
      }
    } catch {
      // Fail silently on oEmbed timeout/error
    }
  }

  if (!title && url) {
    title = "Música compartilhada";
  }

  return { title, artist, url, cover };
}

export async function updateSessionMusic(
  sessionId: string,
  ownerToken: string,
  musicInput: {
    title?: unknown;
    artist?: unknown;
    url?: unknown;
    cover?: unknown;
    clear?: boolean;
  }
): Promise<{ ok: true; music: MusicInfo | null } | null> {
  const ownerHash = hashToken(ownerToken);

  if (musicInput.clear) {
    const res = await query<{ id: string }>(
      `UPDATE public.location_sessions
          SET music_title = NULL,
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
      [sessionId, ownerHash]
    );
    if (!res.rows.length) return null;
    return { ok: true, music: null };
  }

  const resolved = await resolveMusicInput(musicInput);
  if (!resolved.title && !resolved.url) {
    const res = await query<{ id: string }>(
      `UPDATE public.location_sessions
          SET music_title = NULL,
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
      [sessionId, ownerHash]
    );
    if (!res.rows.length) return null;
    return { ok: true, music: null };
  }

  const res = await query<{
    music_title: string;
    music_artist: string | null;
    music_url: string | null;
    music_cover: string | null;
    music_updated_at: string;
  }>(
    `UPDATE public.location_sessions
        SET music_title = $3,
            music_artist = $4,
            music_url = $5,
            music_cover = $6,
            music_updated_at = now(),
            updated_at = now()
      WHERE id = $1::uuid
        AND owner_hash = $2
        AND active = true
        AND (expires_at IS NULL OR expires_at > now())
      RETURNING music_title, music_artist, music_url, music_cover, music_updated_at`,
    [sessionId, ownerHash, resolved.title, resolved.artist, resolved.url, resolved.cover]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    ok: true,
    music: {
      title: row.music_title,
      artist: row.music_artist,
      url: row.music_url,
      cover: row.music_cover,
      updatedAt: row.music_updated_at,
    },
  };
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function sanitizeRoutePoints(route: unknown): [number, number][] {
  if (!Array.isArray(route)) return [];
  const out: [number, number][] = [];
  for (const pt of route) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lat = Number(pt[0]);
    const lon = Number(pt[1]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      out.push([lat, lon]);
      if (out.length >= 250) break;
    }
  }
  return out;
}

export async function updateSessionDestination(
  sessionId: string,
  ownerToken: string,
  input: {
    name?: unknown;
    lat?: unknown;
    lon?: unknown;
    route?: unknown;
    etaSeconds?: unknown;
    remainingMeters?: unknown;
    clear?: boolean;
  }
): Promise<{ ok: true; destination: DestinationInfo | null } | null> {
  const ownerHash = hashToken(ownerToken);

  if (input.clear) {
    const res = await query<{ id: string }>(
      `UPDATE public.location_sessions
          SET dest_name = NULL,
              dest_lat = NULL,
              dest_lon = NULL,
              route_geojson = NULL,
              eta_seconds = NULL,
              remaining_meters = NULL,
              updated_at = now()
        WHERE id = $1::uuid
          AND owner_hash = $2
          AND active = true
          AND (expires_at IS NULL OR expires_at > now())
        RETURNING id`,
      [sessionId, ownerHash]
    );
    if (!res.rows.length) return null;
    return { ok: true, destination: null };
  }

  const lat = Number(input.lat);
  const lon = Number(input.lon);
  const name = sanitizeText(input.name, 140);
  if (
    !name ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new Error("Destino inválido.");
  }

  const route = sanitizeRoutePoints(input.route);
  const etaRaw = Number(input.etaSeconds);
  const etaSeconds =
    Number.isFinite(etaRaw) && etaRaw >= 0 ? Math.round(etaRaw) : null;
  const remRaw = Number(input.remainingMeters);
  const remainingMeters =
    Number.isFinite(remRaw) && remRaw >= 0 ? Math.round(remRaw) : null;

  const res = await query<{
    dest_name: string;
    dest_lat: number;
    dest_lon: number;
    route_geojson: [number, number][] | null;
    eta_seconds: number | null;
    remaining_meters: number | null;
  }>(
    `UPDATE public.location_sessions
        SET dest_name = $3,
            dest_lat = $4,
            dest_lon = $5,
            route_geojson = $6::jsonb,
            eta_seconds = $7,
            remaining_meters = $8,
            updated_at = now()
      WHERE id = $1::uuid
        AND owner_hash = $2
        AND active = true
        AND (expires_at IS NULL OR expires_at > now())
      RETURNING dest_name, dest_lat, dest_lon, route_geojson, eta_seconds, remaining_meters`,
    [sessionId, ownerHash, name, lat, lon, JSON.stringify(route), etaSeconds, remainingMeters]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    ok: true,
    destination: {
      name: row.dest_name,
      lat: row.dest_lat,
      lon: row.dest_lon,
      route: Array.isArray(row.route_geojson) ? row.route_geojson : [],
      etaSeconds: row.eta_seconds,
      remainingMeters: row.remaining_meters,
    },
  };
}

export type LocationUpdateInput = {
  sessionId: string;
  ownerToken: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  battery?: number | null;
  charging?: boolean | null;
  musicTitle?: string | null;
  musicArtist?: string | null;
  musicUrl?: string | null;
  musicCover?: string | null;
  etaSeconds?: number | null;
  remainingMeters?: number | null;
  route?: [number, number][] | null;
};

function sanitizeNumber(v: unknown, min?: number, max?: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (min !== undefined && v < min) return null;
  if (max !== undefined && v > max) return null;
  return v;
}

export async function recordLocationUpdate(
  input: LocationUpdateInput
): Promise<{ ok: true; lastSeenAt: string } | null> {
  const { sessionId, ownerToken, latitude, longitude } = input;
  if (
    !sessionId ||
    !ownerToken ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Dados de localização inválidos.");
  }

  const accuracy = sanitizeNumber(input.accuracy, 0);
  const speed = sanitizeNumber(input.speed, 0);
  const heading = sanitizeNumber(input.heading, 0, 360);
  const batteryRaw = sanitizeNumber(input.battery, 0, 100);
  const battery = batteryRaw !== null ? Math.round(batteryRaw) : null;
  const charging = typeof input.charging === "boolean" ? input.charging : null;

  const musicTitle = sanitizeText(input.musicTitle, 140);
  const musicArtist = sanitizeText(input.musicArtist, 100);
  const musicUrl = sanitizeHttpUrl(input.musicUrl);
  const musicCover = sanitizeHttpUrl(input.musicCover);
  const hasMusic = Boolean(musicTitle);

  const etaRaw = sanitizeNumber(input.etaSeconds, 0);
  const etaSeconds = etaRaw !== null ? Math.round(etaRaw) : null;
  const remRaw = sanitizeNumber(input.remainingMeters, 0);
  const remainingMeters = remRaw !== null ? Math.round(remRaw) : null;
  const sanitizedRoute = input.route ? sanitizeRoutePoints(input.route) : [];
  const hasRoute = sanitizedRoute.length > 1;

  const ownerHash = hashToken(ownerToken);

  const updated = await query<{ id: string; last_seen_at: string }>(
    `UPDATE public.location_sessions
       SET latitude = $3,
           longitude = $4,
           accuracy = $5,
           speed = $6,
           heading = $7,
           battery = COALESCE($8, battery),
           charging = COALESCE($9, charging),
           music_title = CASE WHEN $10::boolean THEN $11 ELSE music_title END,
           music_artist = CASE WHEN $10::boolean THEN $12 ELSE music_artist END,
           music_url = CASE WHEN $10::boolean THEN $13 ELSE music_url END,
           music_cover = CASE WHEN $10::boolean THEN $14 ELSE music_cover END,
           music_updated_at = CASE WHEN $10::boolean THEN now() ELSE music_updated_at END,
           eta_seconds = COALESCE($15, eta_seconds),
           remaining_meters = COALESCE($16, remaining_meters),
           route_geojson = CASE WHEN $17::boolean THEN $18::jsonb ELSE route_geojson END,
           updated_at = now(),
           last_seen_at = now()
     WHERE id = $1::uuid
       AND owner_hash = $2
       AND active = true
       AND (expires_at IS NULL OR expires_at > now())
     RETURNING id, last_seen_at`,
    [
      sessionId,
      ownerHash,
      latitude,
      longitude,
      accuracy,
      speed,
      heading,
      battery,
      charging,
      hasMusic,
      musicTitle,
      musicArtist,
      musicUrl,
      musicCover,
      etaSeconds,
      remainingMeters,
      hasRoute,
      hasRoute ? JSON.stringify(sanitizedRoute) : null,
    ]
  );

  if (!updated.rows.length) return null;

  const lastPoint = await query<{
    latitude: number;
    longitude: number;
    recorded_at: string;
  }>(
    `SELECT latitude, longitude, recorded_at
       FROM public.location_points
      WHERE session_id = $1::uuid
      ORDER BY recorded_at DESC
      LIMIT 1`,
    [sessionId]
  );

  let shouldInsertPoint = true;
  if (lastPoint.rows.length > 0) {
    const prev = lastPoint.rows[0];
    const dist = haversineMeters(prev.latitude, prev.longitude, latitude, longitude);
    const elapsedMs = Date.now() - new Date(prev.recorded_at).getTime();
    shouldInsertPoint = dist >= 15 || elapsedMs >= 30000;
  }

  if (shouldInsertPoint) {
    await query(
      `INSERT INTO public.location_points
         (session_id, latitude, longitude, accuracy, speed, heading)
       VALUES ($1::uuid, $2, $3, $4, $5, $6)`,
      [sessionId, latitude, longitude, accuracy, speed, heading]
    );

    await query(
      `DELETE FROM public.location_points
        WHERE session_id = $1::uuid
          AND id NOT IN (
            SELECT id
              FROM public.location_points
             WHERE session_id = $1::uuid
             ORDER BY recorded_at DESC
             LIMIT 200
          )`,
      [sessionId]
    );
  }

  return { ok: true, lastSeenAt: updated.rows[0].last_seen_at };
}
