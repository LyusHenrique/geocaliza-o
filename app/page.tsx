"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

const NavMap = dynamic(() => import("@/components/NavMap"), {
  ssr: false,
  loading: () => <div className="mapLoading">Carregando GPS…</div>,
});

type GeoSearchResult = {
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
};

type NavStep = {
  instruction: string;
  street: string;
  distance: number;
  duration: number;
  type: string;
  modifier: string;
  lat: number;
  lon: number;
};

type NavRoute = {
  destName: string;
  destLat: number;
  destLon: number;
  polyline: [number, number][];
  steps: NavStep[];
  distanceMeters: number;
  durationSeconds: number;
};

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

function nearestPointDistanceMeters(
  lat: number,
  lon: number,
  polyline: [number, number][]
): number {
  let min = Infinity;
  for (let i = 0; i < polyline.length; i++) {
    const d = distanceMeters(lat, lon, polyline[i][0], polyline[i][1]);
    if (d < min) min = d;
  }
  return min;
}

function formatDist(m: number | null): string {
  if (m == null) return "—";
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

function formatDur(sec: number | null): string {
  if (sec == null) return "—";
  if (sec <= 30) return "Chegando";
  const mins = Math.max(1, Math.round(sec / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function formatArrival(sec: number | null): string {
  if (sec == null) return "—";
  const t = new Date(Date.now() + sec * 1000);
  return t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function speakPt(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "pt-BR";
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {}
}

function TurnIcon({ modifier, type }: { modifier?: string; type?: string }) {
  if (type === "arrive") {
    return (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    );
  }
  if (modifier === "left" || modifier === "sharp left" || modifier === "slight left") {
    return (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 14L4 9l5-5" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </svg>
    );
  }
  if (modifier === "right" || modifier === "sharp right" || modifier === "slight right") {
    return (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 14l5-5-5-5" />
        <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
      </svg>
    );
  }
  if (modifier === "uturn") {
    return (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 14l-4 4 4 4" />
        <path d="M5 18h7a5 5 0 0 0 0-10H9" />
      </svg>
    );
  }
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </svg>
  );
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

  const [destQuery, setDestQuery] = useState("");
  const [destResults, setDestResults] = useState<GeoSearchResult[]>([]);
  const [searchingDest, setSearchingDest] = useState(false);
  const [routeProfile, setRouteProfile] = useState<"driving" | "foot">("driving");
  const [navRoute, setNavRoute] = useState<NavRoute | null>(null);
  const [navFullscreen, setNavFullscreen] = useState(false);
  const [navStepIdx, setNavStepIdx] = useState(0);
  const [navRemainingM, setNavRemainingM] = useState<number | null>(null);
  const [navEtaSec, setNavEtaSec] = useState<number | null>(null);
  const [navHeading, setNavHeading] = useState<number | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [arrived, setArrived] = useState(false);

  const watchId = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const runningRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const wakeEnabledRef = useRef(true);
  const lastPushRef = useRef<{ time: number; lat: number; lon: number } | null>(null);
  const pendingQueueRef = useRef<QueuedPosition | null>(null);
  const navRouteRef = useRef<NavRoute | null>(null);
  const navStepIdxRef = useRef(0);
  const lastRerouteAtRef = useRef(0);
  const lastSpokenStepRef = useRef(-1);
  const voiceEnabledRef = useRef(true);
  const routeProfileRef = useRef<"driving" | "foot">("driving");
  const arrivedRef = useRef(false);

  useEffect(() => {
    wakeEnabledRef.current = wakeEnabled;
  }, [wakeEnabled]);

  useEffect(() => {
    navRouteRef.current = navRoute;
  }, [navRoute]);

  useEffect(() => {
    navStepIdxRef.current = navStepIdx;
  }, [navStepIdx]);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    routeProfileRef.current = routeProfile;
  }, [routeProfile]);

  useEffect(() => {
    arrivedRef.current = arrived;
  }, [arrived]);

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

      if (pos.heading != null) {
        setNavHeading(pos.heading);
      }

      let etaSecondsPayload: number | null = null;
      let remainingMetersPayload: number | null = null;
      let updatedRoutePayload: [number, number][] | null = null;

      const activeRoute = navRouteRef.current;
      if (activeRoute) {
        const destDist = distanceMeters(
          pos.latitude,
          pos.longitude,
          activeRoute.destLat,
          activeRoute.destLon
        );

        if (destDist < 35) {
          etaSecondsPayload = 0;
          remainingMetersPayload = 0;
          setNavEtaSec(0);
          setNavRemainingM(0);
          if (!arrivedRef.current) {
            setArrived(true);
            arrivedRef.current = true;
            if (voiceEnabledRef.current) speakPt("Você chegou ao destino");
          }
        } else {
          if (arrivedRef.current) {
            setArrived(false);
            arrivedRef.current = false;
          }

          if (
            activeRoute.polyline.length > 1 &&
            nearestPointDistanceMeters(pos.latitude, pos.longitude, activeRoute.polyline) > 65 &&
            Date.now() - lastRerouteAtRef.current > 15000
          ) {
            lastRerouteAtRef.current = Date.now();
            try {
              const rr = await fetch(
                `/api/geo/route?fromLat=${pos.latitude}&fromLon=${pos.longitude}&toLat=${activeRoute.destLat}&toLon=${activeRoute.destLon}&profile=${routeProfileRef.current}`,
                { cache: "no-store" }
              );
              if (rr.ok) {
                const rd = await rr.json();
                const rerouted: NavRoute = {
                  destName: activeRoute.destName,
                  destLat: activeRoute.destLat,
                  destLon: activeRoute.destLon,
                  polyline: rd.polyline || [],
                  steps: rd.steps || [],
                  distanceMeters: rd.distanceMeters ?? 0,
                  durationSeconds: rd.durationSeconds ?? 0,
                };
                navRouteRef.current = rerouted;
                setNavRoute(rerouted);
                setNavStepIdx(0);
                navStepIdxRef.current = 0;
                lastSpokenStepRef.current = -1;
                updatedRoutePayload = rerouted.polyline;
              }
            } catch {}
          }

          const routeNow = navRouteRef.current || activeRoute;
          let stepIdx = navStepIdxRef.current;
          const steps = routeNow.steps;

          if (steps.length > 0) {
            while (stepIdx + 1 < steps.length) {
              const nextStep = steps[stepIdx + 1];
              if (distanceMeters(pos.latitude, pos.longitude, nextStep.lat, nextStep.lon) < 35) {
                stepIdx += 1;
              } else {
                break;
              }
            }
            if (stepIdx !== navStepIdxRef.current) {
              navStepIdxRef.current = stepIdx;
              setNavStepIdx(stepIdx);
            }

            if (voiceEnabledRef.current && lastSpokenStepRef.current !== stepIdx) {
              lastSpokenStepRef.current = stepIdx;
              const s = steps[stepIdx];
              if (s?.instruction) speakPt(s.instruction);
            }

            let remM = 0;
            let remSec = 0;
            for (let i = stepIdx; i < steps.length; i++) {
              remM += steps[i].distance || 0;
              remSec += steps[i].duration || 0;
            }
            remainingMetersPayload = Math.round(remM);
            etaSecondsPayload = Math.round(remSec);
          } else {
            remainingMetersPayload = Math.round(destDist);
            const fallbackSpeed = routeProfileRef.current === "foot" ? 1.3 : 10;
            etaSecondsPayload = Math.round(destDist / fallbackSpeed);
          }

          setNavRemainingM(remainingMetersPayload);
          setNavEtaSec(etaSecondsPayload);
        }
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
          etaSeconds: etaSecondsPayload,
          remainingMeters: remainingMetersPayload,
          route: updatedRoutePayload,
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
            if (st.destination?.lat != null && st.destination?.lon != null) {
              const restored: NavRoute = {
                destName: st.destination.name,
                destLat: st.destination.lat,
                destLon: st.destination.lon,
                polyline: st.destination.route || [],
                steps: [],
                distanceMeters: st.destination.remainingMeters ?? 0,
                durationSeconds: st.destination.etaSeconds ?? 0,
              };
              setNavRoute(restored);
              navRouteRef.current = restored;
              setNavRemainingM(st.destination.remainingMeters ?? null);
              setNavEtaSec(st.destination.etaSeconds ?? null);
            }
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

  useEffect(() => {
    const q = destQuery.trim();
    if (q.length < 2) {
      setDestResults([]);
      setSearchingDest(false);
      return;
    }

    let cancelled = false;
    setSearchingDest(true);
    const t = window.setTimeout(async () => {
      try {
        const bias = lastCoords ? `&lat=${lastCoords.lat}&lon=${lastCoords.lon}` : "";
        const res = await fetch(`/api/geo/search?q=${encodeURIComponent(q)}${bias}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!cancelled) {
          setDestResults(Array.isArray(data.results) ? data.results : []);
        }
      } catch {
        if (!cancelled) setDestResults([]);
      } finally {
        if (!cancelled) setSearchingDest(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [destQuery, lastCoords]);

  async function selectDestination(item: GeoSearchResult) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const origin = await new Promise<{ lat: number; lon: number }>((resolve, reject) => {
        if (lastCoords) {
          resolve({ lat: lastCoords.lat, lon: lastCoords.lon });
          return;
        }
        if (!("geolocation" in navigator)) {
          reject(new Error("Este navegador não oferece suporte à localização."));
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
          () => reject(new Error("Permita a localização para calcular a rota.")),
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
        );
      });

      const rtRes = await fetch(
        `/api/geo/route?fromLat=${origin.lat}&fromLon=${origin.lon}&toLat=${item.lat}&toLon=${item.lon}&profile=${routeProfile}`,
        { cache: "no-store" }
      );
      const rtData = await rtRes.json();
      if (!rtRes.ok) {
        throw new Error(rtData.error || "Não foi possível calcular a rota.");
      }

      const routeObj: NavRoute = {
        destName: item.name,
        destLat: item.lat,
        destLon: item.lon,
        polyline: rtData.polyline || [],
        steps: rtData.steps || [],
        distanceMeters: rtData.distanceMeters ?? 0,
        durationSeconds: rtData.durationSeconds ?? 0,
      };

      await api({
        action: "destination",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
        name: routeObj.destName,
        lat: routeObj.destLat,
        lon: routeObj.destLon,
        route: routeObj.polyline,
        etaSeconds: routeObj.durationSeconds,
        remainingMeters: routeObj.distanceMeters,
      });

      setNavRoute(routeObj);
      navRouteRef.current = routeObj;
      setNavStepIdx(0);
      navStepIdxRef.current = 0;
      lastSpokenStepRef.current = 0;
      setNavRemainingM(routeObj.distanceMeters);
      setNavEtaSec(routeObj.durationSeconds);
      setArrived(false);
      arrivedRef.current = false;
      setDestQuery("");
      setDestResults([]);
      setLastCoords({ lat: origin.lat, lon: origin.lon, acc: lastCoords?.acc ?? null });
      setNavFullscreen(true);
      start();

      if (voiceEnabled && routeObj.steps[0]?.instruction) {
        speakPt(routeObj.steps[0].instruction);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao iniciar navegação GPS.");
    } finally {
      setBusy(false);
    }
  }

  async function clearDestination() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await api({
        action: "destination",
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
        clear: true,
      });
      setNavRoute(null);
      navRouteRef.current = null;
      setNavFullscreen(false);
      setNavRemainingM(null);
      setNavEtaSec(null);
      setArrived(false);
      arrivedRef.current = false;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao encerrar rota.");
    } finally {
      setBusy(false);
    }
  }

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
      setNavRoute(null);
      navRouteRef.current = null;
      setNavFullscreen(false);
      setNavRemainingM(null);
      setNavEtaSec(null);
      setArrived(false);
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
          <span className="brandMark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            </svg>
          </span>
          <span>Onde estou</span>
        </div>
        <span className="pill">
          {session ? (session.expiresAt ? "Temporário" : "Permanente") : "Privado"}
        </span>
      </header>

      {installPrompt && (
        <section className="installBanner">
          <span>Instale como aplicativo na tela inicial.</span>
          <button type="button" className="miniBtn active" onClick={handleInstall}>
            Instalar app
          </button>
        </section>
      )}

      {!session ? (
        <section className="card">
          <p className="leadText">
            Crie um link privado para compartilhar sua localização em tempo real sem instalar nada.
          </p>

          <div className="field">
            <label>Recado no mapa</label>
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
            Criar link privado
          </button>

          <button
            type="button"
            className="btn secondary"
            onClick={() => setRecoverOpen((v) => !v)}
          >
            {recoverOpen ? "Fechar recuperação" : "Recuperar com código"}
          </button>

          {recoverOpen && (
            <div className="subDetails stack">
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

          <div className="mutedText">{message}</div>
          {error && <div className="error">{error}</div>}
        </section>
      ) : (
        <>
          <section className="card">
            <div className="statusRow">
              <div className="status">
                <span className={`dot ${running ? (pendingRetry ? "amber" : "live") : "stale"}`} />
                <span>
                  {running
                    ? pendingRetry
                      ? "Reconectando envio..."
                      : "Compartilhando ao vivo"
                    : "Compartilhamento pausado"}
                </span>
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
                  {wakeEnabled && wakeActive ? "Tela ativa ✓" : "Manter tela ativa"}
                </button>
              )}
            </div>

            {!running ? (
              <button className="btn primary" onClick={start}>
                Ativar localização
              </button>
            ) : (
              <button className="btn secondary" onClick={() => stopWatch(true)}>
                Pausar atualizações
              </button>
            )}

            {(lastSentAt || lastCoords) && (
              <div className="inlineMeta">
                <span>
                  Último envio:{" "}
                  <strong>
                    {lastSentAt ? new Date(lastSentAt).toLocaleTimeString("pt-BR") : "—"}
                  </strong>
                </span>
                <span>
                  Precisão GPS:{" "}
                  <strong>
                    {lastCoords?.acc != null ? `± ${Math.round(lastCoords.acc)} m` : "—"}
                  </strong>
                </span>
              </div>
            )}

            <div className="mutedText">{message}</div>
            {error && <div className="error">{error}</div>}
          </section>

          <section className="card">
            <div className="statusRow">
              <h2 className="cardTitle">Navegação GPS</h2>
              <div className="segGroup" role="group" aria-label="Modo de transporte">
                <button
                  type="button"
                  className={`segBtn ${routeProfile === "driving" ? "active" : ""}`}
                  onClick={() => setRouteProfile("driving")}
                >
                  Carro
                </button>
                <button
                  type="button"
                  className={`segBtn ${routeProfile === "foot" ? "active" : ""}`}
                  onClick={() => setRouteProfile("foot")}
                >
                  A pé
                </button>
              </div>
            </div>

            {navRoute ? (
              <>
                <div className="navSummaryBox">
                  <div>
                    <small>Destino ativo</small>
                    <strong>{navRoute.destName}</strong>
                  </div>
                  <span className="mutedText">
                    {arrived
                      ? "Chegou"
                      : `${formatDist(navRemainingM)} · ${formatDur(navEtaSec)}`}
                  </span>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => setNavFullscreen(true)}
                  >
                    Abrir tela GPS
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={clearDestination}
                    disabled={busy}
                  >
                    Encerrar rota
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <input
                    value={destQuery}
                    onChange={(e) => setDestQuery(e.target.value)}
                    placeholder="Para onde você vai? (rua, bairro ou local)"
                  />
                </div>
                {searchingDest && <p className="mutedText">Buscando endereços...</p>}
                {destResults.length > 0 && (
                  <div className="searchList">
                    {destResults.map((item, idx) => (
                      <button
                        key={`${item.lat}-${item.lon}-${idx}`}
                        type="button"
                        className="searchItem"
                        onClick={() => selectDestination(item)}
                        disabled={busy}
                      >
                        <strong>{item.name}</strong>
                        {item.subtitle && <span>{item.subtitle}</span>}
                      </button>
                    ))}
                  </div>
                )}
                <p className="mutedText">
                  Ao escolher o destino, o GPS abre na sua tela e envia a rota + previsão de
                  chegada no mesmo link privado.
                </p>
              </>
            )}
          </section>

          <section className="card">
            <h2 className="cardTitle">Link privado</h2>
            {session.viewerUrl ? (
              <>
                <div className="linkbox">{session.viewerUrl}</div>
                <div className="actions">
                  <button className="btn primary" onClick={share}>
                    Compartilhar
                  </button>
                  <button
                    className="btn secondary"
                    onClick={() => copyText(session.viewerUrl, "link")}
                  >
                    {copied === "link" ? "Copiado ✓" : "Copiar link"}
                  </button>
                </div>
              </>
            ) : (
              <p className="mutedText">
                Sessão recuperada. O link anterior continua funcionando; para obter um novo link,
                use &ldquo;Gerar novo link&rdquo; nas opções abaixo.
              </p>
            )}

            {session.recoveryCode && (
              <div className="recoveryBox">
                <div>
                  <small>Código de recuperação</small>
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
          </section>

          <section className="card">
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

            <div className="divider" />

            <div className="statusRow">
              <h2 className="cardTitle">Música (Spotify)</h2>
              {spotifyConnected ? (
                <span className="spotifyBadge">Conectado · automático</span>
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
                Spotify conectado. A música atual sincroniza automaticamente no mapa.
              </div>
            )}
            {spotifyBanner === "error" && (
              <div className="error">
                Não foi possível concluir o login do Spotify. Tente novamente.
              </div>
            )}

            {spotifyConnected ? (
              <>
                <div className="musicCard">
                  {currentMusic?.cover && (
                    <div className="musicThumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={currentMusic.cover} alt={currentMusic.title} />
                    </div>
                  )}
                  <div className="musicMeta">
                    <span className="musicEyebrow">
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
                        : "Aguardando música"}
                    </span>
                    <strong>
                      {currentMusic
                        ? currentMusic.title
                        : "Dê play em uma música no Spotify"}
                    </strong>
                    {currentMusic?.artist && <span>{currentMusic.artist}</span>}
                  </div>
                  <button
                    type="button"
                    className="miniBtn"
                    onClick={() => refreshSpotifyStatus(true)}
                    disabled={busy}
                  >
                    Atualizar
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
                  Conectar Spotify
                </button>
                {!spotifyEnabled && (
                  <p className="mutedText">
                    Configure <code>SPOTIFY_CLIENT_ID</code> e{" "}
                    <code>SPOTIFY_CLIENT_SECRET</code> no Netlify para ativar.
                  </p>
                )}
                {currentMusic && (
                  <div className="musicCard">
                    <div className="musicMeta">
                      <strong>{currentMusic.title}</strong>
                      {currentMusic.artist && <span>{currentMusic.artist}</span>}
                    </div>
                  </div>
                )}
                <div className="field">
                  <input
                    value={musicTitleInput}
                    maxLength={300}
                    onChange={(e) => setMusicTitleInput(e.target.value)}
                    placeholder="Ou cole um link do Spotify / YouTube"
                  />
                </div>
                <div className="inlineInput">
                  <input
                    value={musicArtistInput}
                    maxLength={100}
                    onChange={(e) => setMusicArtistInput(e.target.value)}
                    placeholder="Artista (opcional)"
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
          </section>

          <details className="card detailsCard">
            <summary>Mais opções</summary>
            <div className="stack">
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
                <details className="subDetails">
                  <summary>Webhook 24/7 (OwnTracks / MacroDroid)</summary>
                  <div className="stack" style={{ marginTop: 10 }}>
                    <p className="mutedText">
                      Use esta URL no <strong>OwnTracks</strong> (modo HTTP) para GPS em segundo
                      plano, ou envie GET com <code>&amp;music=NOME&amp;artist=ARTISTA</code>.
                    </p>
                    <div className="linkbox">{session.webhookUrl}</div>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => copyText(session.webhookUrl!, "webhook")}
                    >
                      {copied === "webhook" ? "Copiado ✓" : "Copiar webhook"}
                    </button>
                  </div>
                </details>
              )}

              <button className="btn danger" onClick={stop}>
                Encerrar e invalidar link
              </button>
              <p className="mutedText">Validade: {fmt(session.expiresAt)}</p>
            </div>
          </details>
        </>
      )}

      {navFullscreen && navRoute && (
        <div className="navOverlay">
          <div className="navTurnBanner">
            <div className="navTurnIcon">
              <TurnIcon
                modifier={navRoute.steps[navStepIdx]?.modifier}
                type={arrived ? "arrive" : navRoute.steps[navStepIdx]?.type}
              />
            </div>
            <div className="navTurnText">
              <small>
                {arrived
                  ? "Destino alcançado"
                  : navRoute.steps[navStepIdx]?.distance
                    ? `Em ${formatDist(navRoute.steps[navStepIdx].distance)}`
                    : "Siga a rota"}
              </small>
              <strong>
                {arrived
                  ? `Você chegou em ${navRoute.destName}`
                  : navRoute.steps[navStepIdx]?.instruction || `Indo para ${navRoute.destName}`}
              </strong>
            </div>
            <button
              type="button"
              className={`miniBtn ${voiceEnabled ? "active" : ""}`}
              onClick={() => {
                const next = !voiceEnabled;
                setVoiceEnabled(next);
                voiceEnabledRef.current = next;
                if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
                  window.speechSynthesis.cancel();
                }
              }}
            >
              {voiceEnabled ? "Voz ON" : "Voz OFF"}
            </button>
          </div>

          <div className="navMapArea">
            <NavMap
              latitude={lastCoords?.lat ?? navRoute.destLat}
              longitude={lastCoords?.lon ?? navRoute.destLon}
              heading={navHeading}
              destLat={navRoute.destLat}
              destLon={navRoute.destLon}
              polyline={navRoute.polyline}
            />
          </div>

          <div className="navBottomBar">
            <div className="navEtaRow">
              <div className="navEtaMain">
                <strong>{arrived ? "Chegou" : formatDur(navEtaSec)}</strong>
                <span>
                  {formatDist(navRemainingM)} · Chega {formatArrival(navEtaSec)}
                </span>
              </div>
              <div className="statusChip">
                <span className={`dot ${running ? (pendingRetry ? "amber" : "live") : "stale"}`} />
                <span>{running ? "Ao vivo" : "Pausado"}</span>
              </div>
            </div>
            <div className="navBtnRow">
              {session?.viewerUrl && (
                <button
                  type="button"
                  className="miniBtn"
                  onClick={() => copyText(session.viewerUrl, "link")}
                >
                  {copied === "link" ? "Link copiado ✓" : "Copiar link"}
                </button>
              )}
              <button
                type="button"
                className="miniBtn"
                onClick={() => setNavFullscreen(false)}
              >
                Minimizar
              </button>
              <button
                type="button"
                className="miniBtn active"
                onClick={clearDestination}
                disabled={busy}
              >
                Encerrar rota
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
