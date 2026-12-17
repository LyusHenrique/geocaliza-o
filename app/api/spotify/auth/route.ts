import { NextRequest, NextResponse } from "next/server";
import { hashToken, query } from "@/lib/server";
import { buildSpotifyAuthUrl, isSpotifyConfigured } from "@/lib/spotify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.nextUrl.host;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) {
    return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  }

  try {
    const { sessionId, ownerToken } = (await req.json()) as {
      sessionId?: string;
      ownerToken?: string;
    };

    if (
      typeof sessionId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId) ||
      typeof ownerToken !== "string" ||
      !ownerToken
    ) {
      return NextResponse.json({ error: "Sessão inválida." }, { status: 400 });
    }

    if (!isSpotifyConfigured()) {
      return NextResponse.json(
        {
          error:
            "Spotify ainda não configurado no servidor (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET).",
        },
        { status: 503 }
      );
    }

    const ownerHash = hashToken(ownerToken);
    const owned = await query<{ id: string }>(
      `SELECT id
         FROM public.location_sessions
        WHERE id = $1::uuid
          AND owner_hash = $2
          AND active = true
          AND (expires_at IS NULL OR expires_at > now())
        LIMIT 1`,
      [sessionId, ownerHash]
    );

    if (!owned.rows.length) {
      return NextResponse.json({ error: "Sessão inválida, encerrada ou expirada." }, { status: 403 });
    }

    return NextResponse.json({
      authUrl: buildSpotifyAuthUrl(req, sessionId, ownerHash),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Erro ao iniciar login com Spotify." },
      { status: 500 }
    );
  }
}
