-- Schema PostgreSQL para o app Onde estou ❤️
-- Execute no banco PostgreSQL (ex.: psql -U onde_estou -d onde_estou -f db/schema.sql)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.location_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_hash text NOT NULL UNIQUE,
  viewer_hash text NOT NULL UNIQUE,
  recovery_hash text UNIQUE,
  label text NOT NULL DEFAULT 'Acompanhando meu caminho ❤️',
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  speed double precision,
  heading double precision,
  battery integer,
  charging boolean,
  music_title text,
  music_artist text,
  music_url text,
  music_cover text,
  music_updated_at timestamptz,
  spotify_refresh_token text,
  spotify_access_token text,
  spotify_token_expires_at timestamptz,
  spotify_last_sync_at timestamptz,
  spotify_playing boolean,
  dest_name text,
  dest_lat double precision,
  dest_lon double precision,
  route_geojson jsonb,
  eta_seconds integer,
  remaining_meters integer,
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.location_points (
  id bigserial PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.location_sessions(id) ON DELETE CASCADE,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  accuracy double precision,
  speed double precision,
  heading double precision,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS location_points_session_time_idx
  ON public.location_points (session_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS location_sessions_expires_at_idx
  ON public.location_sessions (expires_at)
  WHERE expires_at IS NOT NULL;
