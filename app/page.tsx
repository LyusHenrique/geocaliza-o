"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type MusicInfo = {
  title: string;
  artist: string | null;
  url: string | null;
  cover: string | null;
  updatedAt: string | null;
  isPlaying?: boolean;
};

type Session = {
  sessionId: string;
  ownerToken: string;
  viewerUrl: string;
  webhookUrl?: string;
  recoveryCode?: string;
  expiresAt: string | null;
  label?: string;
};

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
};

type BatteryManagerLike = {
  level: number;
  charging: boolean;
};

type QueuedPosition = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
};

const STORAGE_KEY = "onde-estou-session";
const AUTOSHARE_KEY = "onde-estou-autoshare";

const DURATION_OPTIONS: { label: string; hours: number | null }[] = [
  { label: "Permanente", hours: null },
  { label: "24 horas", hours: 24 },
  { label: "7 dias", hours: 24 * 7 },
  { label: "30 dias", hours: 24 * 30 },
];

const fmt = (date: string | null) =>
  date
    ? new Date(date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
    : "Permanente (sem expiração)";

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("Crie um link privado permanente para começar.");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"" | "link" | "recovery" | "webhook">("");
  const [durationHours, setDurationHours] = useState<number | null>(null);
  const [labelInput, setLabelInput] = useState("Acompanhando meu caminho ❤️");
  const [musicTitleInput, setMusicTitleInput] = useState("");
  const [musicArtistInput, setMusicArtistInput] = useState("");
  const [currentMusic, setCurrentMusic] = useState<MusicInfo | null>(null);
  const [spotifyEnabled, setSpotifyEnabled] = useState(false);
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [spotifyBanner, setSpotifyBanner] = useState<"" | "connected" | "error">("");
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverInput, setRecoverInput] = useState("");
  const [wakeEnabled, setWakeEnabled] = useState(true);
  const [wakeActive, setWakeActive] = useState(false);
  const [pendingRetry, setPendingRetry] = useState(false);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [lastCoords, setLastCoords] = useState<{
    lat: number;
    lon: number;
    acc: number | null;
  } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [busy, setBusy] = useState(false);

  const watchId = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const runningRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wakeEnabledRef = useRef(true);
  const lastPushRef = useRef<{ time: number; lat: number; lon: number } | null>(null);
  const pendingQueueRef = useRef<QueuedPosition | null>(null);

  useEffect(() => {
    wakeEnabledRef.current = wakeEnabled;
  }, [wakeEnabled]);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
    }
    setWakeActive(false);
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (!wakeEnabledRef.current || typeof navigator === "undefined") return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    try {
      const sentinel = await nav.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeActive(true);
    } catch {
      setWakeActive(false);
    }
  }, []);

  const api = useCallback(async (body: object) => {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || "Ocorreu um erro.") as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data;
  }, []);

  const stopWatch = useCallback(
    (clearAutoShare = false) => {
      if (watchId.current !== null && typeof navigator !== "undefined") {
        navigator.geolocation?.clearWatch(watchId.current);
      }
      watchId.current = null;
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
      if (retryTimerRef.current) window.clearInterval(retryTimerRef.current);
      retryTimerRef.current = null;
      pendingQueueRef.current = null;
      setPendingRetry(false);
      runningRef.current = false;
      setRunning(false);
      if (clearAutoShare) {
        localStorage.removeItem(AUTOSHARE_KEY);
      }
      releaseWakeLock();
    },
    [releaseWakeLock]
  );

  const readBattery = async (): Promise<{ battery: number | null; charging: boolean | null }> => {
    try {
      const nav = navigator as Navigator & {
        getBattery?: () => Promise<BatteryManagerLike>;
      };
      if (!nav.getBattery) return { battery: null, charging: null };
      const b = await nav.getBattery();
      return { battery: Math.round(b.level * 100), charging: b.charging };
    } catch {
      return { battery: null, charging: null };
    }
  };

  const pushPosition = useCallback(
    async (pos: QueuedPosition, force = false) => {
      const current = sessionRef.current;
      if (!current) return;

      const prev = lastPushRef.current;
      if (!force && prev) {
        const elapsed = Date.now() - prev.time;
        const moved = distanceMeters(prev.lat, prev.lon, pos.latitude, pos.longitude);
        if (elapsed < 2500 && moved < 20) return;
      }

      try {
        const bat = await readBattery();
        const res = await api({
          action: "update",
          sessionId: current.sessionId,
          ownerToken: current.ownerToken,
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
          speed: pos.speed,
          heading: pos.heading,
          battery: bat.battery,
          charging: bat.charging,
        });
        lastPushRef.current = { time: Date.now(), lat: pos.latitude, lon: pos.longitude };
        pendingQueueRef.current = null;
        setPendingRetry(false);
        setError("");
        setLastSentAt(res.lastSeenAt || new Date().toISOString());
        setLastCoords({ lat: pos.latitude, lon: pos.longitude, acc: pos.accuracy });
        setMessage("Sua localização está sendo compartilhada ao vivo.");
      } catch (e) {
        const status = (e as { status?: number })?.status;
        if (status === 403) {
          setError(e instanceof Error ? e.message : "Sessão expirada ou encerrada.");
          stopWatch(true);
          return;
        }
        pendingQueueRef.current = pos;
        setPendingRetry(true);
        setMessage("Sem conexão no momento. Reenviando automaticamente assim que voltar...");
      }
    },
    [api, stopWatch]
  );

  const start = useCallback(() => {
    const current = sessionRef.current;
    if (!current) {
      setError("Crie um link privado primeiro.");
      return;
    }
    if (!("geolocation" in navigator)) {
      setError("Este navegador não oferece suporte à localização.");
      return;
    }

    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }

    setError("");
    setMessage("Aguardando autorização de localização...");
    localStorage.setItem(AUTOSHARE_KEY, "1");
    runningRef.current = true;
    setRunning(true);
    requestWakeLock();

    const handlePos = (geo: GeolocationPosition, force = false) => {
      pushPosition(
        {
          latitude: geo.coords.latitude,
          longitude: geo.coords.longitude,
          accuracy: Number.isFinite(geo.coords.accuracy) ? geo.coords.accuracy : null,
          speed:
            geo.coords.speed !== null && Number.isFinite(geo.coords.speed)
              ? geo.coords.speed
              : null,
          heading:
            geo.coords.heading !== null && Number.isFinite(geo.coords.heading)
              ? geo.coords.heading
              : null,
        },
        force
      );
    };

    watchId.current = navigator.geolocation.watchPosition(
      (pos) => handlePos(pos),
      (err) => {
        if (err.code === 1) {
          setError("Permita o acesso à localização nas configurações do navegador.");
          stopWatch(true);
          return;
        }
        setMessage("Sinal de GPS fraco. Tentando novamente...");
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 }
    );

    if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
    heartbeatRef.current = window.setInterval(() => {
      if (!runningRef.current) return;
      const last = lastPushRef.current?.time || 0;
      if (Date.now() - last > 18000) {
        navigator.geolocation.getCurrentPosition(
          (pos) => handlePos(pos, true),
          () => {},
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
        );
      }
    }, 20000);

    if (retryTimerRef.current) window.clearInterval(retryTimerRef.current);
    retryTimerRef.current = window.setInterval(() => {
      if (pendingQueueRef.current && navigator.onLine) {
        pushPosition(pendingQueueRef.current, true);
      }
    }, 5000);
  }, [pushPosition, requestWakeLock, stopWatch]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const spStatus = sp.get("spotify");
    if (spStatus === "connected" || spStatus === "error") {
      setSpotifyBanner(spStatus);
      sp.delete("spotify");
      const clean = sp.toString();
      window.history.replaceState({}, "", clean ? `${window.location.pathname}?${clean}` : window.location.pathname);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as Session;
        setSession(saved);
        sessionRef.current = saved;
        if (saved.label) setLabelInput(saved.label);
        setMessage("Validando sessão salva...");

        api({
          action: "status",
          sessionId: saved.sessionId,
          ownerToken: saved.ownerToken,
        })
          .then((st) => {
            const updated: Session = {
              ...saved,
              label: st.label,
              expiresAt: st.expiresAt,
              webhookUrl: st.webhookUrl || saved.webhookUrl,
            };
            setSession(updated);
            sessionRef.current = updated;
            setLabelInput(st.label);
            setCurrentMusic(st.music || null);
            setSpotifyEnabled(Boolean(st.spotifyEnabled));
            setSpotifyConnected(Boolean(st.spotifyConnected));
            if (st.music?.title) setMusicTitleInput(st.music.title);
            if (st.music?.artist) setMusicArtistInput(st.music.artist);
            if (st.lastSeenAt) setLastSentAt(st.lastSeenAt);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
            if (localStorage.getItem(AUTOSHARE_KEY) === "1") {
              start();
            } else {
              setMessage("Sessão ativa neste aparelho.");
            }
          })
          .catch((e) => {
            const status = (e as { status?: number })?.status;
            if (status === 404 || status === 400) {
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem(AUTOSHARE_KEY);
              setSession(null);
              sessionRef.current = null;
              setMessage("Sua sessão anterior foi encerrada. Crie um novo link.");
            } else {
              setMessage("Sessão encontrada (modo offline).");
              if (localStorage.getItem(AUTOSHARE_KEY) === "1") start();
            }
          });
      } catch {}
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible" && runningRef.current) {
        requestWakeLock();
        navigator.geolocation?.getCurrentPosition(
          (pos) =>
            pushPosition(
              {
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
                speed: pos.coords.speed,
                heading: pos.coords.heading,
              },
              true
            ),
          () => {},
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
        );
      }
    };

    const onOnline = () => {
      if (pendingQueueRef.current) {
        pushPosition(pendingQueueRef.current, true);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      stopWatch(false);
    };
  }, [api, pushPosition, requestWakeLock, start, stopWatch]);

  const refreshSpotifyStatus = useCallback(
    async (force = false) => {
      const current = sessionRef.current;
      if (!current) return;
      try {
        const st = await api({
          action: "status",
          sessionId: current.sessionId,
          ownerToken: current.ownerToken,
          forceSync: force,
        });
        setCurrentMusic(st.music || null);
        setSpotifyConnected(Boolean(st.spotifyConnected));
      } catch {}
    },
    [api]
  );

  useEffect(() => {
    if (!spotifyConnected) return;
    const onVis = () => {
      if (document.visibilityState === "visible") {
        refreshSpotifyStatus(true);
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshSpotifyStatus(false);
      }
    }, 10000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [spotifyConnected, refreshSpotifyStatus]);

  async function create() {
    setBusy(true);
    setError("");
    setMessage("Criando seu link privado...");
    try {
      const data = await api({
        action: "create",
        durationHours,
        label: labelInput,
      });
      const next: Session = {
        sessionId: data.sessionId,
        ownerToken: data.ownerToken,
        viewerUrl: data.viewerUrl,
        webhookUrl: data.webhookUrl,
        recoveryCode: data.recoveryCode,
        expiresAt: data.expiresAt,
        label: data.label,
      };
      setSession(next);
      sessionRef.current = next;
      setCurrentMusic(null);
      setSpotifyEnabled(Boolean(data.spotifyEnabled));
      setSpotifyConnected(false);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage("Link criado! Salve seu código de recuperação e ative a localização.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao criar link.");
    } finally {
      setBusy(false);
    }
  }

  async function recoverSession() {
    if (!recoverInput.trim()) return;
    setBusy(true);
    setError("");
    try {
      const data = await api({ action: "recover", recoveryCode: recoverInput.trim() });
      const next: Session = {
        sessionId: data.sessionId,
        ownerToken: data.ownerToken,
        viewerUrl: "",
        webhookUrl: data.webhookUrl,
        expiresAt: data.expiresAt,
        label: data.label,
      };
      setSession(next);
      sessionRef.current = next;
      setLabelInput(data.label || "Acompanhando meu caminho ❤️");
      setSpotifyEnabled(Boolean(data.spotifyEnabled));
      setSpotifyConnected(Boolean(data.spotifyConnected));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setRecoverOpen(false);
      setRecoverInput("");
      setMessage(
        "Sessão recuperada neste aparelho! O link anterior dela continua funcionando. Se precisar reenviar o link, toque em 'Gerar novo link'."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível recuperar a sessão.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMeta() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const data = await api({
        action: "meta",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
        label: labelInput,
      });
      const next = { ...session, label: data.label, expiresAt: data.expiresAt };
      setSession(next);
      sessionRef.current = next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage("Recado atualizado no mapa.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao salvar recado.");
    } finally {
      setBusy(false);
    }
  }

  async function saveMusic(clear = false) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const data = await api({
        action: "music",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
        title: clear ? "" : musicTitleInput,
        artist: clear ? "" : musicArtistInput,
        clear,
      });
      setCurrentMusic(data.music || null);
      if (clear) {
        setMusicTitleInput("");
        setMusicArtistInput("");
        setMessage("Música removida do mapa.");
      } else {
        if (data.music?.title) setMusicTitleInput(data.music.title);
        if (data.music?.artist) setMusicArtistInput(data.music.artist);
        setMessage("Música atualizada no mapa! 🎵");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao atualizar música.");
    } finally {
      setBusy(false);
    }
  }

  async function connectSpotify() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/spotify/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.sessionId,
          ownerToken: session.ownerToken,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.authUrl) {
        throw new Error(data.error || "Não foi possível conectar ao Spotify.");
      }
      window.location.href = data.authUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao conectar Spotify.");
      setBusy(false);
    }
  }

  async function disconnectSpotify() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await api({
        action: "disconnect_spotify",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
      });
      setSpotifyConnected(false);
      setCurrentMusic(null);
      setMusicTitleInput("");
      setMusicArtistInput("");
      setMessage("Spotify desconectado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao desconectar Spotify.");
    } finally {
      setBusy(false);
    }
  }

  async function rotateViewer() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const data = await api({
        action: "rotate_viewer",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
      });
      const next = { ...session, viewerUrl: data.viewerUrl };
      setSession(next);
      sessionRef.current = next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage("Novo link gerado. O link anterior foi invalidado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao gerar novo link.");
    } finally {
      setBusy(false);
    }
  }

  async function clearTrail() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await api({
        action: "clear_trail",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
      });
      setMessage("Histórico de trajeto limpo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao limpar trajeto.");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    const current = sessionRef.current;
    stopWatch(true);
    setError("");
    if (!current) return;
    try {
      await api({
        action: "stop",
        sessionId: current.sessionId,
        ownerToken: current.ownerToken,
      });
      localStorage.removeItem(STORAGE_KEY);
      setSession(null);
      sessionRef.current = null;
      setCurrentMusic(null);
      setSpotifyConnected(false);
      setMusicTitleInput("");
      setMusicArtistInput("");
      setLastSentAt(null);
      setLastCoords(null);
      setMessage("Compartilhamento encerrado. O link não mostra mais sua localização.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível encerrar.");
    }
  }

  async function copyText(text: string, which: "link" | "recovery" | "webhook") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(""), 2200);
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione e copie manualmente.");
    }
  }

  async function share() {
    if (!session?.viewerUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Onde estou ❤️",
          text: "Acompanhe minha localização por este link privado:",
          url: session.viewerUrl,
        });
      } catch {}
    } else {
      copyText(session.viewerUrl, "link");
    }
  }

  async function handleInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstallPrompt(null);
  }

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <span className="brandIcon">♥</span> Onde estou ❤️
        </div>
        <span className="pill">
          {session ? (session.expiresAt ? "TEMPORÁRIO" : "PERMANENTE") : "TEMPO REAL"}
        </span>
      </header>

      <section className="hero">
        <div className="eyebrow">Mesmo longe, pertinho do coração</div>
        <h1>Deixe quem você ama pertinho.</h1>
        <p>
          Um app privado e persistente para mostrar seu caminho ao vivo por um link único, sem
          criar conta.
        </p>
      </section>

      {installPrompt && (
        <section className="installBanner">
          <span>Instale como aplicativo na tela inicial para abrir mais rápido.</span>
          <button type="button" className="miniBtn active" onClick={handleInstall}>
            Instalar app
          </button>
        </section>
      )}

      <section className="panel stack">
        <div className="statusRow">
          <div className="status">
            <span className={`dot ${running ? (pendingRetry ? "amber" : "live") : ""}`} />
            {running
              ? pendingRetry
                ? "Reconectando envio..."
                : "Compartilhamento ativo"
              : "Compartilhamento pausado"}
          </div>
          {running && (
            <button
              type="button"
              className={`miniBtn ${wakeEnabled && wakeActive ? "active" : ""}`}
              onClick={() => {
                const next = !wakeEnabled;
                setWakeEnabled(next);
                wakeEnabledRef.current = next;
                if (next) requestWakeLock();
                else releaseWakeLock();
              }}
            >
              {wakeEnabled && wakeActive ? "Tela sempre ativa ✓" : "Manter tela ativa"}
            </button>
          )}
        </div>

        {!session ? (
          <>
            <div className="field">
              <label>Recado exibido no mapa</label>
              <input
                value={labelInput}
                maxLength={120}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Ex.: Indo te ver ❤️"
              />
            </div>

            <div className="field">
              <label>Duração do link</label>
              <div className="pillGroup">
                {DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`choicePill ${durationHours === opt.hours ? "selected" : ""}`}
                    onClick={() => setDurationHours(opt.hours)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button className="btn primary" onClick={create} disabled={busy}>
              Criar meu link privado
            </button>

            <button
              type="button"
              className="btn secondary"
              onClick={() => setRecoverOpen((v) => !v)}
            >
              {recoverOpen ? "Fechar recuperação" : "Já tenho um código de recuperação"}
            </button>

            {recoverOpen && (
              <div className="drawer stack">
                <div className="field">
                  <label>Código de recuperação (ex.: XXXX-XXXX-XXXX)</label>
                  <input
                    value={recoverInput}
                    onChange={(e) => setRecoverInput(e.target.value)}
                    placeholder="Cole o código salvo anteriormente"
                  />
                </div>
                <button
                  type="button"
                  className="btn primary"
                  onClick={recoverSession}
                  disabled={busy || !recoverInput.trim()}
                >
                  Recuperar sessão neste aparelho
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {session.viewerUrl ? (
              <>
                <div className="field">
                  <label>Link privado para enviar a ela</label>
                  <div className="linkbox">{session.viewerUrl}</div>
                </div>
                <div className="actions">
                  <button className="btn primary" onClick={share}>
                    Enviar pelo WhatsApp / compartilhar
                  </button>
                  <button
                    className="btn secondary"
                    onClick={() => copyText(session.viewerUrl, "link")}
                  >
                    {copied === "link" ? "Link copiado ✓" : "Copiar link"}
                  </button>
                </div>
              </>
            ) : (
              <div className="note">
                Sessão recuperada! O link enviado anteriormente continua ativo. Caso queira um
                novo link para copiar, toque em &ldquo;Gerar novo link&rdquo; abaixo.
              </div>
            )}

            {session.recoveryCode && (
              <div className="recoveryBox">
                <div>
                  <small>Código de recuperação (guarde para usar em outro celular)</small>
                  <strong>{session.recoveryCode}</strong>
                </div>
                <button
                  type="button"
                  className="miniBtn"
                  onClick={() => copyText(session.recoveryCode!, "recovery")}
                >
                  {copied === "recovery" ? "Copiado ✓" : "Copiar"}
                </button>
              </div>
            )}

            <div className="field">
              <label>Recado no mapa</label>
              <div className="inlineInput">
                <input
                  value={labelInput}
                  maxLength={120}
                  onChange={(e) => setLabelInput(e.target.value)}
                />
                <button
                  type="button"
                  className="miniBtn active"
                  onClick={saveMeta}
                  disabled={busy}
                >
                  Salvar
                </button>
              </div>
            </div>

            <div className="drawer stack">
              <div className="statusRow">
                <strong style={{ fontSize: 13, color: "#ffdbe7" }}>Ouvindo agora 🎵</strong>
                {spotifyConnected ? (
                  <span className="spotifyBadge">Spotify conectado · automático ✓</span>
                ) : (
                  currentMusic && (
                    <button
                      type="button"
                      className="miniBtn"
                      onClick={() => saveMusic(true)}
                      disabled={busy}
                    >
                      Limpar
                    </button>
                  )
                )}
              </div>

              {spotifyBanner === "connected" && (
                <div className="success">
                  Spotify conectado! A música atual agora sincroniza automaticamente no mapa.
                </div>
              )}
              {spotifyBanner === "error" && (
                <div className="error">
                  Não foi possível concluir o login do Spotify. Tente novamente.
                </div>
              )}

              {spotifyConnected ? (
                <>
                  <div className="musicCard" style={{ padding: "9px 11px" }}>
                    {currentMusic?.cover && (
                      <div className="musicThumb" style={{ width: 40, height: 40 }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={currentMusic.cover} alt={currentMusic.title} />
                      </div>
                    )}
                    <div className="musicMeta">
                      <small className="musicEyebrow">
                        <span
                          className={`eqInline ${currentMusic?.isPlaying === false ? "paused" : ""}`}
                          aria-hidden="true"
                        >
                          <span />
                          <span />
                          <span />
                        </span>
                        {currentMusic
                          ? currentMusic.isPlaying === false
                            ? "Pausado no Spotify"
                            : "Tocando agora"
                          : "Spotify aguardando"}
                      </small>
                      <strong>
                        {currentMusic
                          ? currentMusic.title
                          : "Abra o Spotify e dê play em uma música"}
                      </strong>
                      {currentMusic?.artist && <span>{currentMusic.artist}</span>}
                    </div>
                    <button
                      type="button"
                      className="miniBtn"
                      onClick={() => refreshSpotifyStatus(true)}
                      disabled={busy}
                    >
                      Atualizar ↻
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={disconnectSpotify}
                    disabled={busy}
                  >
                    Desconectar Spotify
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn spotifyBtn"
                    onClick={connectSpotify}
                    disabled={busy}
                  >
                    Conectar Spotify (automático)
                  </button>
                  {!spotifyEnabled && (
                    <div className="note" style={{ textAlign: "left" }}>
                      Para ativar o login automático, adicione <code>SPOTIFY_CLIENT_ID</code> e{" "}
                      <code>SPOTIFY_CLIENT_SECRET</code> no Netlify.
                    </div>
                  )}
                  {currentMusic && (
                    <div className="musicPill">
                      <span>
                        ♫ {currentMusic.title}
                        {currentMusic.artist ? ` — ${currentMusic.artist}` : ""}
                      </span>
                    </div>
                  )}
                  <div className="field">
                    <input
                      value={musicTitleInput}
                      maxLength={300}
                      onChange={(e) => setMusicTitleInput(e.target.value)}
                      placeholder="Ou digite o nome / cole link do Spotify / YouTube"
                    />
                  </div>
                  <div className="inlineInput">
                    <input
                      value={musicArtistInput}
                      maxLength={100}
                      onChange={(e) => setMusicArtistInput(e.target.value)}
                      placeholder="Artista (opcional se colar link)"
                    />
                    <button
                      type="button"
                      className="miniBtn active"
                      onClick={() => saveMusic(false)}
                      disabled={busy || !musicTitleInput.trim()}
                    >
                      Atualizar
                    </button>
                  </div>
                </>
              )}
            </div>

            {!running ? (
              <button className="btn primary" onClick={start}>
                Ativar minha localização em tempo real
              </button>
            ) : (
              <button className="btn secondary" onClick={() => stopWatch(true)}>
                Pausar atualizações neste aparelho
              </button>
            )}

            {(lastSentAt || lastCoords) && (
              <div className="infoGrid">
                <div className="info">
                  <small>Último envio</small>
                  <strong>
                    {lastSentAt ? new Date(lastSentAt).toLocaleTimeString("pt-BR") : "—"}
                  </strong>
                </div>
                <div className="info">
                  <small>Precisão GPS</small>
                  <strong>
                    {lastCoords?.acc != null ? `± ${Math.round(lastCoords.acc)} m` : "—"}
                  </strong>
                </div>
              </div>
            )}

            <div className="actions">
              <button
                type="button"
                className="btn secondary"
                onClick={rotateViewer}
                disabled={busy}
              >
                Gerar novo link
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={clearTrail}
                disabled={busy}
              >
                Limpar trajeto
              </button>
            </div>

            {session.webhookUrl && (
              <details className="drawer">
                <summary>Automação 24/7: GPS + Música tocando (OwnTracks / MacroDroid)</summary>
                <div className="stack" style={{ marginTop: 10 }}>
                  <p className="note" style={{ textAlign: "left" }}>
                    <strong>Localização em segundo plano:</strong> cole esta URL no{" "}
                    <strong>OwnTracks</strong> (modo HTTP) ou <strong>GPSLogger</strong>.
                  </p>
                  <p className="note" style={{ textAlign: "left" }}>
                    <strong>Música automática do celular:</strong> no Android (MacroDroid / Tasker),
                    ao detectar notificação do Spotify ou YouTube Music, envie um GET para a mesma
                    URL acrescentando <code>&amp;music=NOME&amp;artist=ARTISTA</code> (sem precisar
                    de GPS).
                  </p>
                  <div className="linkbox">{session.webhookUrl}</div>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => copyText(session.webhookUrl!, "webhook")}
                  >
                    {copied === "webhook" ? "URL do webhook copiada ✓" : "Copiar URL do webhook"}
                  </button>
                </div>
              </details>
            )}

            <button className="btn danger" onClick={stop}>
              Encerrar e invalidar o link
            </button>
            <div className="note">Validade: {fmt(session.expiresAt)}</div>
          </>
        )}

        <div className="status">{message}</div>
        {error && <div className="error">{error}</div>}
      </section>

      <div className="footer">
        Sua localização só é enviada após sua autorização. Com a opção &ldquo;Tela sempre
        ativa&rdquo; ou o webhook em segundo plano, seu trajeto permanece contínuo. ❤️
      </div>
    </main>
  );
}
