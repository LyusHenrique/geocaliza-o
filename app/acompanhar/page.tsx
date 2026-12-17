"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

const LocationMap = dynamic(() => import("./LocationMap"), {
  ssr: false,
  loading: () => <div className="mapLoading">Carregando o mapa…</div>,
});

type MusicInfo = {
  title: string;
  artist: string | null;
  url: string | null;
  cover: string | null;
  updatedAt: string | null;
  isPlaying?: boolean;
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
    window.addEventListener("online", onOnlineHandler);

    function onOnlineHandler() {
      onVisibilityOrOnline();
    }

    const clock = window.setInterval(() => setTick((n) => n + 1), 1000);

    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onOnlineHandler);
    };
  }, []);

  const hasPosition = !!loc && !loc.waiting && loc.latitude != null && loc.longitude != null;
  const lastSeen = loc?.last_seen_at || loc?.updated_at;
  const freshness = hasPosition
    ? formatElapsed(lastSeen)
    : { text: "Aguardando localização", state: "stale" as const };

  const spotifyEmbedUrl = getSpotifyEmbedUrl(loc?.music?.url);
  const mapsLink = hasPosition
    ? `https://www.google.com/maps?q=${loc!.latitude},${loc!.longitude}`
    : "#";
  const wazeLink = hasPosition
    ? `https://waze.com/ul?ll=${loc!.latitude},${loc!.longitude}&navigate=yes`
    : "#";
  const speedKmh =
    loc?.speed != null && Number.isFinite(loc.speed) ? Math.round(loc.speed * 3.6) : null;

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <span className="brandIcon">♥</span> Onde estou ❤️
        </div>
        <span className="pill">{loc?.expires_at ? "TEMPO LIMITADO" : "LINK PERMANENTE"}</span>
      </header>

      <section className="hero">
        <div className="eyebrow">Um pedacinho do caminho até você</div>
        <h1>Acompanhe meus passos. ❤️</h1>
        <p>
          {loc?.label
            ? loc.label
            : "Enquanto estiver compartilhando, você consegue ver onde estou em tempo real."}
        </p>
      </section>

      <section className="panel stack">
        <div className="statusRow">
          <div className="statusChip">
            <span className={`dot ${freshness.state}`} />
            <span>{freshness.text}</span>
          </div>
          {hasPosition && (
            <button
              type="button"
              className={`miniBtn ${autoCenter ? "active" : ""}`}
              onClick={() => setAutoCenter((v) => !v)}
            >
              {autoCenter ? "Seguindo no mapa" : "Centralizar ♥"}
            </button>
          )}
        </div>

        {loc?.music?.title &&
          (spotifyEmbedUrl ? (
            <div className="musicSection">
              <div className="musicHeader">
                <small className="musicEyebrow">
                  <span
                    className={`eqInline ${loc.music.isPlaying === false ? "paused" : ""}`}
                    aria-hidden="true"
                  >
                    <span />
                    <span />
                    <span />
                  </span>
                  {loc.music.isPlaying === false ? "Pausado no Spotify" : "Ouvindo agora"}
                </small>
                {loc.music.url && (
                  <a
                    className="musicAppLink"
                    href={loc.music.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir no app ↗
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
            </div>
          ) : (
            <div className="musicCard">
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
                <small className="musicEyebrow">
                  <span
                    className={`eqInline ${loc.music.isPlaying === false ? "paused" : ""}`}
                    aria-hidden="true"
                  >
                    <span />
                    <span />
                    <span />
                  </span>
                  {loc.music.isPlaying === false ? "Pausado no Spotify" : "Ouvindo agora"}
                </small>
                <strong>{loc.music.title}</strong>
                {loc.music.artist && <span>{loc.music.artist}</span>}
              </div>
              {loc.music.url && (
                <a
                  className="miniBtn active"
                  href={loc.music.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ textDecoration: "none" }}
                >
                  Ouvir ↗
                </a>
              )}
            </div>
          ))}

        {error ? (
          <div className="error">{error}</div>
        ) : loc?.waiting ? (
          <p className="note">
            O link está ativo. Aguardando a primeira localização do aparelho...
          </p>
        ) : null}

        {hasPosition && (
          <>
            <div className="mapWrap">
              <LocationMap
                latitude={loc!.latitude!}
                longitude={loc!.longitude!}
                accuracy={loc!.accuracy}
                trail={loc!.trail || []}
                autoCenter={autoCenter}
                onManualMove={handleManualMove}
              />
              {!autoCenter && (
                <button
                  type="button"
                  className="mapRecenterFloat"
                  onClick={() => setAutoCenter(true)}
                >
                  Centralizar ♥
                </button>
              )}
            </div>

            <div className="infoGrid infoGrid4">
              <div className="info">
                <span className="infoLabel">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <polyline points="12 7 12 12 15 14" />
                  </svg>
                  Atualizado
                </span>
                <strong>
                  {lastSeen ? new Date(lastSeen).toLocaleTimeString("pt-BR") : "—"}
                </strong>
              </div>
              <div className="info">
                <span className="infoLabel">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="7" />
                    <line x1="12" y1="2" x2="12" y2="5" />
                    <line x1="12" y1="19" x2="12" y2="22" />
                    <line x1="2" y1="12" x2="5" y2="12" />
                    <line x1="19" y1="12" x2="22" y2="12" />
                  </svg>
                  Precisão
                </span>
                <strong>
                  {loc?.accuracy != null ? `± ${Math.round(loc.accuracy)} m` : "—"}
                </strong>
              </div>
              <div className="info">
                <span className="infoLabel">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 14l4-4" />
                    <path d="M3.34 19a10 10 0 1 1 17.32 0" />
                  </svg>
                  Velocidade
                </span>
                <strong>{speedKmh !== null ? `${speedKmh} km/h` : "—"}</strong>
              </div>
              <div className="info">
                <span className="infoLabel">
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

            <div className="actions">
              <a
                className="btn primary btnIcon"
                href={mapsLink}
                target="_blank"
                rel="noreferrer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
                Abrir no Google Maps
              </a>
              <a
                className="btn secondary btnIcon"
                href={wazeLink}
                target="_blank"
                rel="noreferrer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="3 11 22 2 13 21 11 13 3 11" />
                </svg>
                Abrir no Waze
              </a>
            </div>
          </>
        )}

        <div className="note">
          Atualização automática a cada 2,5 segundos enquanto a tela está aberta. Arraste o
          mapa livremente ou toque em &ldquo;Centralizar ♥&rdquo; para acompanhar de novo.
        </div>
      </section>

      <div className="footer">
        Com carinho, de onde eu estiver. ❤️
      </div>
    </main>
  );
}
