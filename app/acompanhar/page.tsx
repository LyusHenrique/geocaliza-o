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
          <div className="status">
            <span className={`dot ${freshness.state}`} />
            {freshness.text}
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

        {loc?.music?.title && (
          <div className="musicCard">
            <div className="musicThumb">
              {loc.music.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={loc.music.cover} alt={loc.music.title} />
              ) : (
                <div className={`eqBars ${loc.music.isPlaying === false ? "paused" : ""}`} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
            <div className="musicMeta">
              <small className="musicEyebrow">
                <span className={`eqInline ${loc.music.isPlaying === false ? "paused" : ""}`} aria-hidden="true">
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
        )}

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
            </div>

            <div className="infoGrid">
              <div className="info">
                <small>Última atualização</small>
                <strong>
                  {lastSeen ? new Date(lastSeen).toLocaleTimeString("pt-BR") : "—"}
                </strong>
              </div>
              <div className="info">
                <small>Precisão aproximada</small>
                <strong>
                  {loc?.accuracy != null ? `± ${Math.round(loc.accuracy)} m` : "Indisponível"}
                </strong>
              </div>
              <div className="info">
                <small>Velocidade</small>
                <strong>{speedKmh !== null ? `${speedKmh} km/h` : "—"}</strong>
              </div>
              <div className="info">
                <small>Bateria do aparelho</small>
                <strong>
                  {loc?.battery != null
                    ? `${loc.battery}%${loc.charging ? " ⚡" : ""}`
                    : "—"}
                </strong>
              </div>
            </div>

            <div className="actions">
              <a
                className="btn primary"
                href={mapsLink}
                target="_blank"
                rel="noreferrer"
                style={{ display: "block", textAlign: "center", textDecoration: "none" }}
              >
                Abrir no Google Maps
              </a>
              <a
                className="btn secondary"
                href={wazeLink}
                target="_blank"
                rel="noreferrer"
                style={{ display: "block", textAlign: "center", textDecoration: "none" }}
              >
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
