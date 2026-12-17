import { NextRequest, NextResponse } from "next/server";
import { getAppUrl, query } from "@/lib/server";
import {
  encryptSecret,
  exchangeSpotifyCode,
  isSpotifyConfigured,
  syncSpotifyForSession,
  verifySpotifyState,
  type SpotifySessionRow,
} from "@/lib/spotify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const appUrl = getAppUrl(req);
  const sp = req.nextUrl.searchParams;
  const error = sp.get("error");
  const code = sp.get("code");
  const state = sp.get("state");

  if (error || !code || !state || !isSpotifyConfigured()) {
    return NextResponse.redirect(`${appUrl}/?spotify=error`);
  }

  const verified = verifySpotifyState(state);
  if (!verified) {
    return NextResponse.redirect(`${appUrl}/?spotify=error`);
  }

  try {
    const tokens = await exchangeSpotifyCode(req, code);

    const updated = await query<SpotifySessionRow>(
      `UPDATE public.location_sessions
          SET spotify_refresh_token = $3,
              spotify_access_token = $4,
              spotify_token_expires_at = $5,
              spotify_last_sync_at = NULL,
              updated_at = now()
        WHERE id = $1::uuid
          AND owner_hash = $2
          AND active = true
          AND (expires_at IS NULL OR expires_at > now())
        RETURNING id, spotify_refresh_token, spotify_access_token, spotify_token_expires_at,
                  spotify_last_sync_at, spotify_playing,
                  music_title, music_artist, music_url, music_cover, music_updated_at`,
      [
        verified.sid,
        verified.oh,
        encryptSecret(tokens.refreshToken),
        encryptSecret(tokens.accessToken),
        tokens.expiresAt,
      ]
    );

    if (!updated.rows.length) {
      return NextResponse.redirect(`${appUrl}/?spotify=error`);
    }

    await syncSpotifyForSession(updated.rows[0]);
    return NextResponse.redirect(`${appUrl}/?spotify=connected`);
  } catch (e) {
    console.error(e);
    return NextResponse.redirect(`${appUrl}/?spotify=error`);
  }
}
