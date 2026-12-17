import { NextResponse } from "next/server";
import { query } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await query<{ server_time: string }>("SELECT now() AS server_time");
    return NextResponse.json({
      ok: true,
      db: "connected",
      serverTime: result.rows[0]?.server_time ?? null,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Erro ao conectar ao banco." },
      { status: 500 }
    );
  }
}
