"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

const LocationMap = dynamic(() => import("./LocationMap"), {
  ssr: false,
  loading: () => <div className="mapLoading">Carregando mapa…</div>,
});

type MusicInfo = {
  title: string;
  artist: string | null;
  url: string | null;
  cover: string | null;
  updatedAt: string | null;
  isPlaying?: boolean;
};

type DestinationInfo = {
  name: string;
  lat: number;
  lon: number;
  route: [number, number][];
  etaSeconds: number | null;
  remainingMeters: number | null;
};

type Loc = {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  battery: number | null;
  charging: boolean | null;
  label?: string;
  music?: MusicInfo | null;
  destination?: DestinationInfo | null;
  updated_at?: string;
  last_seen_at?: string;
  expires_at?: string | null;
  trail?: [number, number][];
  waiting?: boolean;
};

function getSpotifyEmbedUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(
    /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|episode)\/([A-Za-z0-9]+)/i
  );
  if (!match) return null;
  return `https://open.spotify.com/embed/${match[1].toLowerCase()}/${match[2]}?utm_source=generator&theme=0`;
}

function formatElapsed(iso?: string): { text: string; state: "live" | "amber" | "stale" } {
  if (!iso) return { text: "Aguardando sinal", state: "stale" };
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return { text: `Ao vivo · há ${diffSec}s`, state: "live" };
  const mins = Math.floor(diffSec / 60);
  if (mins < 10) return { text: `Parado · há ${mins} min`, state: "amber" };
  if (mins < 60) return { text: `Último sinal há ${mins} min`, state: "stale" };
  const hrs = Math.floor(mins / 60);
  return { text: `Último sinal há ${hrs}h`, state: "stale" };
}

function formatDistance(meters: number | null): string {
  if (meters == null) return "";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

function formatEtaClock(etaSeconds: number | null): string {
  if (etaSeconds == null) return "";
  if (etaSeconds <= 30) return "Chegando";
  const arrival = new Date(Date.now() + etaSeconds * 1000);
  return `Chega ~${arrival.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

export default function Follow() {
  const [loc, setLoc] = useState<Loc | null>(null);
  const [error, setError] = useState("");
  const [autoCenter, setAutoCenter] = useState(true);
  const [, setTick] = useState(0);

  const handleManualMove = useCallback(() => {
    setAutoCenter(false);
  }, []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") || "";
    if (!t) {
      setError("Link inválido. Peça um novo link para quem está compartilhando.");
      return;
    }

    let alive = true;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const res = await fetch(`/api/session?t=${encodeURIComponent(t)}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) {
          if (alive) {
            setError(data.error || "Compartilhamento indisponível.");
            setLoc(null);
          }
          return;
        }
        if (alive) {
          setError("");
          setLoc(data);
        }
      } catch {
        if (alive) setError("Sem conexão. Tentando novamente...");
      }
    };

    const schedule = () => {
      if (timer) window.clearInterval(timer);
      const ms = document.visibilityState === "visible" ? 2500 : 10000;
      timer = window.setInterval(poll, ms);
    };

    const onVisibilityOrOnline = () => {
      if (document.visibilityState === "visible" || navigator.onLine) {
        poll();
      }
      schedule();
    };

    poll();
    schedule();
    document.addEventListener("visibilitychange", onVisibilityOrOnline);
    window.addEventListener("online", onVisibilityOrOnline);

    const clock = window.setInterval(() => setTick((n) => n + 1), 1000);

    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onVisibilityOrOnline);
    };
  }, []);

  const hasPosition = !!loc && !loc.waiting && loc.latitude != null && loc.longitude != null;
  const lastSeen = loc?.last_seen_at || loc?.updated_at;
  const freshness = hasPosition
    ? formatElapsed(lastSeen)
    : { text: "Aguardando localização", state: "stale" as const };

  const spotifyEmbedUrl = getSpotifyEmbedUrl(loc?.music?.url);
  const speedKmh =
    loc?.speed != null && Number.isFinite(loc.speed) ? Math.round(loc.speed * 3.6) : null;

  const dest = loc?.destination;
  const remText = dest ? formatDistance(dest.remainingMeters) : "";
  const etaText = dest ? formatEtaClock(dest.etaSeconds) : "";

  return (
    <main className="shell viewerShell">
      <header className="top compactTop">
        <div className="brand">
          <span className="brandMark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
          </span>
          <span>Onde estou</span>
        </div>
        <div className="statusChip">
          <span className={`dot ${freshness.state}`} />
          <span>{freshness.text}</span>
        </div>
      </header>

      {loc?.label && <p className="viewerCaption">{loc.label}</p>}

      {error ? (
        <div className="card">
          <div className="error">{error}</div>
        </div>
      ) : loc?.waiting ? (
        <div className="card">
          <p className="mutedText">
            Link ativo. Aguardando a primeira localização do aparelho...
          </p>
        </div>
      ) : null}

      {hasPosition && (
        <section className="viewerMain">
          {dest && (
            <div className="destBanner">
              <div className="destLeft">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                <span>
                  Destino: <strong>{dest.name}</strong>
                </span>
              </div>
              {(remText || etaText) && (
                <div className="destRight">
                  {remText && <span>{remText}</span>}
                  {remText && etaText && <span>·</span>}
                  {etaText && <strong>{etaText}</strong>}
                </div>
              )}
            </div>
          )}

          <div className="mapWrap viewerMap">
            <LocationMap
              latitude={loc!.latitude!}
              longitude={loc!.longitude!}
              accuracy={loc!.accuracy}
              trail={loc!.trail || []}
              destination={dest}
              autoCenter={autoCenter}
              onManualMove={handleManualMove}
            />
            {!autoCenter && (
              <button
                type="button"
                className="mapRecenterFloat"
                onClick={() => setAutoCenter(true)}
              >
                Centralizar
              </button>
            )}
          </div>

          <div className="telemetryBar">
            <div className="telemetryItem">
              <span className="telemetryLabel">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <polyline points="12 7 12 12 15 14" />
                </svg>
                Atualizado
              </span>
              <strong>{lastSeen ? new Date(lastSeen).toLocaleTimeString("pt-BR") : "—"}</strong>
            </div>
            <div className="telemetryItem">
              <span className="telemetryLabel">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="7" />
                  <line x1="12" y1="2" x2="12" y2="5" />
                  <line x1="12" y1="19" x2="12" y2="22" />
                  <line x1="2" y1="12" x2="5" y2="12" />
                  <line x1="19" y1="12" x2="22" y2="12" />
                </svg>
                Precisão
              </span>
              <strong>{loc?.accuracy != null ? `± ${Math.round(loc.accuracy)} m` : "—"}</strong>
            </div>
            <div className="telemetryItem">
              <span className="telemetryLabel">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 14l4-4" />
                  <path d="M3.34 19a10 10 0 1 1 17.32 0" />
                </svg>
                Velocidade
              </span>
              <strong>{speedKmh !== null ? `${speedKmh} km/h` : "—"}</strong>
            </div>
            <div className="telemetryItem">
              <span className="telemetryLabel">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="2" y="7" width="17" height="10" rx="2" />
                  <line x1="22" y1="11" x2="22" y2="13" />
                </svg>
                Bateria
              </span>
              <strong>
                {loc?.battery != null
                  ? `${loc.battery}%${loc.charging ? " ⚡" : ""}`
                  : "—"}
              </strong>
            </div>
          </div>
        </section>
      )}

      {loc?.music?.title &&
        (spotifyEmbedUrl ? (
          <section className="musicSection">
            <div className="musicHeader">
              <span className="musicEyebrow">
                <span
                  className={`eqInline ${loc.music.isPlaying === false ? "paused" : ""}`}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </span>
                {loc.music.isPlaying === false ? "Pausado no Spotify" : "Ouvindo agora"}
              </span>
              {loc.music.url && (
                <a
                  className="musicAppLink"
                  href={loc.music.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir no Spotify ↗
                </a>
              )}
            </div>
            <iframe
              key={spotifyEmbedUrl}
              src={spotifyEmbedUrl}
              className="spotifyEmbed"
              width="100%"
              height="80"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              title={loc.music.title}
            />
          </section>
        ) : (
          <section className="musicCard">
            <div className="musicThumb">
              {loc.music.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={loc.music.cover} alt={loc.music.title} />
              ) : (
                <div
                  className={`eqBars ${loc.music.isPlaying === false ? "paused" : ""}`}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
            <div className="musicMeta">
              <span className="musicEyebrow">
                <span
                  className={`eqInline ${loc.music.isPlaying === false ? "paused" : ""}`}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </span>
                {loc.music.isPlaying === false ? "Pausado no Spotify" : "Ouvindo agora"}
              </span>
              <strong>{loc.music.title}</strong>
              {loc.music.artist && <span>{loc.music.artist}</span>}
            </div>
            {loc.music.url && (
              <a
                className="musicAppLink"
                href={loc.music.url}
                target="_blank"
                rel="noreferrer"
              >
                Ouvir ↗
              </a>
            )}
          </section>
        ))}
    </main>
  );
}
