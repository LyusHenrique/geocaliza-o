import { createHash, randomBytes } from "crypto";
import type { NextRequest } from "next/server";
import { Pool, type QueryResultRow } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __ondeEstouPool: Pool | undefined;
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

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
           updated_at = now(),
           last_seen_at = now()
     WHERE id = $1::uuid
       AND owner_hash = $2
       AND active = true
       AND (expires_at IS NULL OR expires_at > now())
     RETURNING id, last_seen_at`,
    [sessionId, ownerHash, latitude, longitude, accuracy, speed, heading, battery, charging]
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
