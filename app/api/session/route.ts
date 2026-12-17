import { NextRequest, NextResponse } from "next/server";
import { db, env, hashToken, newToken } from "@/lib/server";

export const dynamic = "force-dynamic";

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === req.nextUrl.host; } catch { return false; }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return fail("Origem não autorizada.", 403);
  try {
    const body = await req.json();
    const action = body.action;

    if (action === "create") {
      const ownerToken = newToken();
      const viewerToken = newToken();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const rows = await db("location_sessions", {
        method: "POST",
        body: JSON.stringify({
          owner_hash: hashToken(ownerToken),
          viewer_hash: hashToken(viewerToken),
          active: true,
          expires_at: expiresAt
        })
      });
      const row = rows[0];
      if (!row?.id) throw new Error("Não foi possível criar a sessão.");
      const appUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, "");
      return NextResponse.json({
        sessionId: row.id, ownerToken,
        viewerUrl: `${appUrl}/acompanhar?t=${encodeURIComponent(viewerToken)}`,
        expiresAt
      });
    }

    if (action === "update") {
      const { sessionId, ownerToken, latitude, longitude, accuracy } = body;
      if (!sessionId || !ownerToken || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return fail("Dados de localização inválidos.");
      const rows = await db(`location_sessions?id=eq.${encodeURIComponent(sessionId)}&owner_hash=eq.${hashToken(ownerToken)}&active=eq.true&expires_at=gt.${encodeURIComponent(new Date().toISOString())}`, {
        method: "PATCH",
        body: JSON.stringify({ latitude, longitude, accuracy: Number.isFinite(accuracy) ? accuracy : null, updated_at: new Date().toISOString() })
      });
      if (!rows.length) return fail("Sessão inválida, encerrada ou expirada.", 403);
      return NextResponse.json({ ok: true });
    }

    if (action === "stop") {
      const { sessionId, ownerToken } = body;
      if (!sessionId || !ownerToken) return fail("Sessão inválida.");
      const rows = await db(`location_sessions?id=eq.${encodeURIComponent(sessionId)}&owner_hash=eq.${hashToken(ownerToken)}&active=eq.true`, {
        method: "PATCH", body: JSON.stringify({ active: false, latitude: null, longitude: null, updated_at: new Date().toISOString() })
      });
      if (!rows.length) return fail("Não foi possível encerrar a sessão.", 403);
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
    if (!token) return fail("Link inválido.");
    const rows = await db(`location_sessions?select=latitude,longitude,accuracy,updated_at,active,expires_at&viewer_hash=eq.${hashToken(token)}&limit=1`);
    const row = rows[0];
    if (!row || !row.active || new Date(row.expires_at).getTime() < Date.now()) return fail("Este compartilhamento foi encerrado ou expirou.", 404);
    if (row.latitude == null || row.longitude == null) return NextResponse.json({ waiting: true, active: true });
    return NextResponse.json({ ...row, waiting: false });
  } catch (e) {
    console.error(e);
    return fail("Não foi possível consultar a localização.", 500);
  }
}