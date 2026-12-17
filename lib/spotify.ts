import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";
import type { NextRequest } from "next/server";
import { getAppUrl, query, sanitizeHttpUrl, type MusicInfo } from "@/lib/server";

export type SpotifySessionRow = {
  id: string;
  spotify_refresh_token: string | null;
  spotify_access_token: string | null;
  spotify_token_expires_at: string | null;
  spotify_last_sync_at: string | null;
  spotify_playing: boolean | null;
  music_title: string | null;
  music_artist: string | null;
  music_url: string | null;
  music_cover: string | null;
  music_updated_at: string | null;
};

export function isSpotifyConfigured(): boolean {
  return Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);
}

function getKey(): Buffer {
  const secret = process.env.SPOTIFY_CLIENT_SECRET || "";
  if (!secret) throw new Error("SPOTIFY_CLIENT_SECRET não configurado.");
  return createHash("sha256").update(secret).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(enc: string | null | undefined): string | null {
  if (!enc) return null;
  const parts = enc.split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    const decipher = createDecipheriv("aes-256-gcm", getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function signSpotifyState(sessionId: string, ownerHash: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sid: sessionId, oh: ownerHash, exp: Date.now() + 10 * 60 * 1000 }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", getKey()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySpotifyState(state: string): { sid: string; oh: string } | null {
  const parts = state.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  try {
    const expected = createHmac("sha256", getKey()).update(payload).digest();
    const actual = Buffer.from(sig, "base64url");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sid?: string;
      oh?: string;
      exp?: number;
    };
    if (!parsed.sid || !parsed.oh || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return { sid: parsed.sid, oh: parsed.oh };
  } catch {
    return null;
  }
}

export function getSpotifyRedirectUri(req: NextRequest): string {
  return `${getAppUrl(req)}/api/spotify/callback`;
}

export function buildSpotifyAuthUrl(
  req: NextRequest,
  sessionId: string,
  ownerHash: string
): string {
  const clientId = process.env.SPOTIFY_CLIENT_ID || "";
  const url = new URL("https://accounts.spotify.com/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("scope", "user-read-currently-playing user-read-playback-state");
  url.searchParams.set("redirect_uri", getSpotifyRedirectUri(req));
  url.searchParams.set("state", signSpotifyState(sessionId, ownerHash));
  url.searchParams.set("show_dialog", "true");
  return url.toString();
}

function basicAuthHeader(): string {
  const clientId = process.env.SPOTIFY_CLIENT_ID || "";
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET || "";
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

export async function exchangeSpotifyCode(
  req: NextRequest,
  code: string
): Promise<{ accessToken: string; refreshToken: string; expiresAt: string }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: getSpotifyRedirectUri(req),
  });

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });

  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!res.ok || !data.access_token || !data.refresh_token) {
    throw new Error(data.error_description || data.error || "Falha ao autenticar no Spotify.");
  }

  const expiresIn = Number.isFinite(data.expires_in) ? Number(data.expires_in) : 3600;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

function cachedMusicFromRow(row: SpotifySessionRow): MusicInfo | null {
  if (!row.music_title) return null;
  return {
    title: row.music_title,
    artist: row.music_artist,
    url: row.music_url,
    cover: row.music_cover,
    updatedAt: row.music_updated_at,
    isPlaying: row.spotify_refresh_token ? Boolean(row.spotify_playing) : true,
  };
}

async function clearSpotifyTokens(sessionId: string) {
  await query(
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
      WHERE id = $1::uuid`,
    [sessionId]
  );
}

export async function syncSpotifyForSession(
  row: SpotifySessionRow,
  force = false
): Promise<MusicInfo | null> {
  if (!isSpotifyConfigured() || !row.spotify_refresh_token) {
    return cachedMusicFromRow(row);
  }

  if (!force && row.spotify_last_sync_at) {
    const elapsed = Date.now() - new Date(row.spotify_last_sync_at).getTime();
    if (elapsed < 5000) {
      return cachedMusicFromRow(row);
    }
  }

  const refreshToken = decryptSecret(row.spotify_refresh_token);
  if (!refreshToken) {
    await clearSpotifyTokens(row.id);
    return null;
  }

  let accessToken = decryptSecret(row.spotify_access_token);
  const expiresAtMs = row.spotify_token_expires_at
    ? new Date(row.spotify_token_expires_at).getTime()
    : 0;

  try {
    if (!accessToken || expiresAtMs - Date.now() < 60000) {
      const tokenBody = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      });

      const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          Authorization: basicAuthHeader(),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };

      if (tokenRes.status === 400 && tokenData.error === "invalid_grant") {
        await clearSpotifyTokens(row.id);
        return null;
      }

      if (!tokenRes.ok || !tokenData.access_token) {
        await query(
          `UPDATE public.location_sessions SET spotify_last_sync_at = now() WHERE id = $1::uuid`,
          [row.id]
        );
        return cachedMusicFromRow(row);
      }

      accessToken = tokenData.access_token;
      const newExpiresAt = new Date(
        Date.now() + (Number(tokenData.expires_in) || 3600) * 1000
      ).toISOString();
      const newEncRefresh = tokenData.refresh_token
        ? encryptSecret(tokenData.refresh_token)
        : row.spotify_refresh_token;

      await query(
        `UPDATE public.location_sessions
            SET spotify_access_token = $2,
                spotify_token_expires_at = $3,
                spotify_refresh_token = $4
          WHERE id = $1::uuid`,
        [row.id, encryptSecret(accessToken), newExpiresAt, newEncRefresh]
      );
    }

    const playerRes = await fetch(
      "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      }
    );

    if (playerRes.status === 204) {
      await query(
        `UPDATE public.location_sessions
            SET spotify_playing = false,
                spotify_last_sync_at = now(),
                music_title = NULL,
                music_artist = NULL,
                music_url = NULL,
                music_cover = NULL,
                music_updated_at = NULL
          WHERE id = $1::uuid`,
        [row.id]
      );
      return null;
    }

    if (!playerRes.ok) {
      await query(
        `UPDATE public.location_sessions SET spotify_last_sync_at = now() WHERE id = $1::uuid`,
        [row.id]
      );
      return cachedMusicFromRow(row);
    }

    const payload = (await playerRes.json()) as {
      is_playing?: boolean;
      item?: {
        name?: string;
        artists?: { name?: string }[];
        show?: { name?: string };
        external_urls?: { spotify?: string };
        album?: { images?: { url?: string }[] };
        images?: { url?: string }[];
      } | null;
    };

    if (!payload.item?.name) {
      await query(
        `UPDATE public.location_sessions
            SET spotify_playing = false,
                spotify_last_sync_at = now(),
                music_title = NULL,
                music_artist = NULL,
                music_url = NULL,
                music_cover = NULL,
                music_updated_at = NULL
          WHERE id = $1::uuid`,
        [row.id]
      );
      return null;
    }

    const isPlaying = Boolean(payload.is_playing);
    const item = payload.item;
    const title = item.name!.trim().slice(0, 140);
    const artistRaw = Array.isArray(item.artists)
      ? item.artists
          .map((a) => a.name)
          .filter(Boolean)
          .join(", ")
      : item.show?.name || "";
    const artist = artistRaw ? artistRaw.trim().slice(0, 100) : null;
    const url = sanitizeHttpUrl(item.external_urls?.spotify);
    const coverRaw =
      item.album?.images?.[1]?.url ||
      item.album?.images?.[0]?.url ||
      item.images?.[0]?.url ||
      null;
    const cover = sanitizeHttpUrl(coverRaw);

    const updated = await query<{ music_updated_at: string }>(
      `UPDATE public.location_sessions
          SET music_title = $2,
              music_artist = $3,
              music_url = $4,
              music_cover = $5,
              music_updated_at = now(),
              spotify_playing = $6,
              spotify_last_sync_at = now()
        WHERE id = $1::uuid
        RETURNING music_updated_at`,
      [row.id, title, artist, url, cover, isPlaying]
    );

    return {
      title,
      artist,
      url,
      cover,
      updatedAt: updated.rows[0]?.music_updated_at || new Date().toISOString(),
      isPlaying,
    };
  } catch {
    try {
      await query(
        `UPDATE public.location_sessions SET spotify_last_sync_at = now() WHERE id = $1::uuid`,
        [row.id]
      );
    } catch {}
    return cachedMusicFromRow(row);
  }
}
