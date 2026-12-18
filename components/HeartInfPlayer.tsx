"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const LOVEFOOL_FALLBACK_URL =
  "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/9a/d1/36/9ad136e0-e328-2593-fc6c-8dbeb818f743/mzaf_2413478528681060781.plus.aac.p.m4a";

const COLS = 90;
const ROWS = 44;
const GLYPHS = " .:-=+*o86&#%@";

const T_DRAW = 4.0;
const T_FILL = 8.0;
const T_PULSE = 18.0;
const BPM = 72;

type SceneName = "spark" | "fill" | "pulse" | "finale";

type SparkParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  char: string;
  warm: boolean;
};

type CodeLine = {
  num: number;
  text: string;
};

const CODE_LINES: CodeLine[] = [
  { num: 18, text: "X, Y = (C + 0.5) * 8 - 360, (R + 0.5) * 16 - 352" },
  { num: 19, text: "RHO = np.hypot(X, Y)" },
  { num: 20, text: "RND = np.random.default_rng(7).random((160, 4))" },
  { num: 21, text: "" },
  { num: 22, text: "def heart_curve(th, s=1.0):      # the classic heart, for Juliana" },
  { num: 23, text: "    c = np.cos(th)" },
  { num: 24, text: "    x = 16 * np.sin(th) ** 3" },
  { num: 25, text: "    y = 13 * c - 5 * c(2 * th) - 2 * c(3 * th) - c(4 * th)" },
  { num: 26, text: "    return x * K * s, HY - (y + 2.54) * K * s" },
  { num: 27, text: "" },
  { num: 28, text: "def inf_curve(t):              # lemniscate of Bernoulli" },
  { num: 29, text: "    d = 1 + np.sin(t) ** 2" },
  { num: 30, text: "    return A * np.cos(t) / d, IY + A * np.sin(t) * np.cos(t) / d" },
  { num: 31, text: "" },
  { num: 32, text: "TH = np.linspace(0, np.pi, 260)" },
  { num: 33, text: "PH = np.linspace(0, 2 * np.pi, 540, endpoint=False)" },
  { num: 47, text: "def prog(t):" },
  { num: 48, text: "    return float(smooth((t - T0) / DRAW))" },
  { num: 49, text: "" },
  { num: 50, text: "def lap(t):" },
  { num: 51, text: "    return 2 * np.pi * ((t - 3.4) / 3.6 + 0.9 * max(t - T_FIN, 0) ** 2)" },
  { num: 65, text: "def inside(px, py):            # is this cell in the heart?" },
  { num: 66, text: "    n = len(TH)" },
  { num: 67, text: "    poly = np.stack([x_r, y_r], -1).astype(np.int32)" },
  { num: 68, text: "    cv2.fillPoly(m, [poly + [360, 352]], 1)" },
  { num: 71, text: "def fill_heart(t, d, ins, tip, top):" },
  { num: 72, text: "    f = float(smooth((t - T_FILL) / 4.0))" },
  { num: 73, text: "    level = tip - (tip - top + 24) * f" },
  { num: 74, text: "    level = level + 7 * np.sin(X / 26 + t * 4) * (1 - f)" },
  { num: 75, text: "    liquid = ins & (Y >= level)" },
  { num: 76, text: "    spec = np.exp(-(((X + 105) / 50) ** 2 + ((Y - HY + 95) / 43) ** 2))" },
  { num: 77, text: "    lum = 0.34 + 0.32 * x + 0.14 * spec" },
  { num: 78, text: "    lum += 0.35 * np.exp(-((Y - level) / 9) ** 2) * (f < 1)" },
  { num: 79, text: "    return lum * liquid, pal(SCARLET, 0.2 + 0.36 * x + 0.5 * spec)" },
  { num: 83, text: "def ripples(it, db, ins):      # rings leave on every beat" },
  { num: 84, text: "    x, ring, m = (t - T_BEAT) * BPM / 60, np.zeros_like(X), 35" },
  { num: 85, text: "    for k in range(3):" },
  { num: 86, text: "        age = (t - T_BEAT) * BPM / 60 - (np.floor(x) - k)" },
  { num: 87, text: "        if x >= 0 and np.floor(x) >= k and 0 <= age < 1.9:" },
  { num: 88, text: "            ring += 0.42 * (1 - age / 1.9) * np.exp(-(db - age * 115))" },
  { num: 93, text: "def art(t):                    # Juliana · infinite pulse" },
  { num: 94, text: "    p = prog(t)" },
  { num: 95, text: "    kick = 0.05 * np.exp(-4 * (t - T_FIN)) * (t > T_FIN)" },
  { num: 96, text: "    s = 1 + 0.05 * beat(t) + kick" },
  { num: 97, text: "    hx, hy = heart_curve(TH, s)" },
  { num: 98, text: "    hx, hy = np.r_[hx, -hx], np.r_[hy, hy]" },
  { num: 99, text: "    cool = 1 - smooth((t - T0 - DRAW) / 0.8)" },
  { num: 100, text: "    hot = np.exp(-((p - Q[dh]) * 9)) * cool" },
  { num: 101, text: "    lum, rgb = fill_heart(t, dh, ins, hy.max(), hy.min())" },
  { num: 102, text: "    rim = np.where(dh < 10, (0.78 + 0.22 * hot), 0)" },
  { num: 103, text: "    ix, iy = inf_curve(PH)" },
  { num: 104, text: "    glow = np.clip((lum * 0.4 + glow) * (1 - 0.12 * beat(t)), 0, 1)" },
  { num: 137, text: "def stars(t, imp, lum, rgb, ch, hx, hy):" },
  { num: 138, text: "    for j in range(4):" },
  { num: 139, text: "        tb = T0 + DRAW * (k + RND[k, j]) / 38" },
  { num: 140, text: "        if not 0 < t - tb < 1.1: continue" },
  { num: 141, text: "        q = prog(tb)" },
  { num: 142, text: "        sx, sy = inf_curve(np.pi / 2 + (2 * j + 5) * q)" },
  { num: 143, text: "        emit(sx, sy, 'Juliana', warm=j < 2)" },
];

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(x: number) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function heartPoint(th: number, s = 1.0): [number, number] {
  const K = 16.5;
  const HY = 8;
  const sin = Math.sin(th);
  const x = 16 * sin * sin * sin;
  const y =
    13 * Math.cos(th) -
    5 * Math.cos(2 * th) -
    2 * Math.cos(3 * th) -
    Math.cos(4 * th);
  return [x * K * s, HY - (y + 2.54) * K * s];
}

function infPoint(phi: number): [number, number] {
  const A = 330;
  const IY = 10;
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const d = 1 + s * s;
  return [(A * c) / d, IY + (A * s * c) / d];
}

function beatWave(t: number): number {
  if (t < T_FILL) return 0;
  const phase = (((t - T_FILL) * BPM) / 60) % 1;
  const p1 = Math.exp(-Math.pow((phase - 0.08) / 0.055, 2));
  const p2 = 0.65 * Math.exp(-Math.pow((phase - 0.24) / 0.065, 2));
  return Math.min(1, p1 + p2);
}

function scarletColor(lum: number, hot: number): [number, number, number] {
  const l = clamp(lum, 0, 1);
  const h = clamp(hot, 0, 1);
  const r = Math.round(clamp(75 + 180 * Math.pow(l, 0.72) + 60 * h, 0, 255));
  const g = Math.round(clamp(12 + 48 * l + 195 * Math.pow(h, 1.3), 0, 255));
  const b = Math.round(clamp(14 + 32 * l + 185 * Math.pow(h, 1.8), 0, 255));
  return [r, g, b];
}

function whiteColor(lum: number, hot: number): [number, number, number] {
  const l = clamp(lum + hot * 0.45, 0, 1);
  const r = Math.round(clamp(82 + 173 * l, 0, 255));
  const g = Math.round(clamp(90 + 165 * l, 0, 255));
  const b = Math.round(clamp(108 + 147 * l, 0, 255));
  return [r, g, b];
}

function pointInHeartPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function highlightCodeLine(text: string) {
  if (!text) return <span>&nbsp;</span>;
  const commentIdx = text.indexOf("#");
  const codePart = commentIdx >= 0 ? text.slice(0, commentIdx) : text;
  const commentPart = commentIdx >= 0 ? text.slice(commentIdx) : "";

  const tokens = codePart.split(
    /(\b(?:def|return|for|in|range|if|not|and|continue|else)\b|\b(?:np|cv2|heart_curve|inf_curve|prog|lap|inside|fill_heart|ripples|art|stars|emit|smooth|max|len)\b|\b\d+(?:\.\d+)?\b|'[^']*')/g
  );

  return (
    <>
      {tokens.map((tok, i) => {
        if (!tok) return null;
        if (/^(def|return|for|in|if|not|and|continue|else)$/.test(tok)) {
          return (
            <span key={i} className="tokKw">
              {tok}
            </span>
          );
        }
        if (
          /^(np|cv2|heart_curve|inf_curve|prog|lap|inside|fill_heart|ripples|art|stars|emit|smooth|max|len|range)$/.test(
            tok
          )
        ) {
          return (
            <span key={i} className="tokFn">
              {tok}
            </span>
          );
        }
        if (/^\d+(?:\.\d+)?$/.test(tok)) {
          return (
            <span key={i} className="tokNum">
              {tok}
            </span>
          );
        }
        if (/^'[^']*'$/.test(tok)) {
          return (
            <span key={i} className="tokStr">
              {tok}
            </span>
          );
        }
        return (
          <span key={i} className="tokPlain">
            {tok}
          </span>
        );
      })}
      {commentPart && <span className="tokCom">{commentPart}</span>}
    </>
  );
}

export default function HeartInfPlayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const codeBoxRef = useRef<HTMLDivElement | null>(null);
  const startMsRef = useRef<number | null>(null);
  const sparksRef = useRef<SparkParticle[]>([]);
  const lastFrameRef = useRef<number>(0);

  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioUrl, setAudioUrl] = useState(LOVEFOOL_FALLBACK_URL);
  const [hud, setHud] = useState({
    elapsed: 0,
    scene: "spark" as SceneName,
    line1: "heart 0%  infinity 0%  sparks 0",
    glyphs: 0,
    activeLineNum: 22,
  });

  // Pre-build static lookup curves once
  const geometry = useMemo(() => {
    const heartRight: [number, number][] = [];
    const heartLeft: [number, number][] = [];
    const N_HALF = 120;
    for (let i = 0; i <= N_HALF; i++) {
      const th = (i / N_HALF) * Math.PI;
      const [x, y] = heartPoint(th, 1);
      heartRight.push([x, y]);
      heartLeft.push([-x, y]);
    }

    const heartClosed: [number, number][] = [
      ...heartRight,
      ...heartLeft.slice().reverse(),
    ];

    const infSamples: [number, number][] = [];
    const N_INF = 280;
    for (let i = 0; i < N_INF; i++) {
      const phi = (i / N_INF) * Math.PI * 2;
      infSamples.push(infPoint(phi));
    }

    return { heartRight, heartLeft, heartClosed, infSamples };
  }, []);

  // Refresh official iTunes Lovefool preview URL silently on mount
  useEffect(() => {
    fetch("https://itunes.apple.com/search?term=Lovefool+The+Cardigans&media=music&entity=song&limit=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const preview = d?.results?.[0]?.previewUrl;
        if (typeof preview === "string" && preview.startsWith("https://")) {
          setAudioUrl(preview);
        }
      })
      .catch(() => {});
  }, []);

  const startExperience = useCallback(async () => {
    sparksRef.current = [];
    startMsRef.current = performance.now();
    lastFrameRef.current = performance.now();
    setStarted(true);

    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = 0;
      audio.volume = 0.85;
      audio.muted = false;
      setMuted(false);
      try {
        await audio.play();
      } catch {
        // Browser blocked audio fallback; user can unmute
      }
    }
  }, []);

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.muted = false;
      setMuted(false);
      audio.play().catch(() => {});
      return;
    }
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }, []);

  // Auto-scroll code window smoothly to active executing line
  useEffect(() => {
    const box = codeBoxRef.current;
    if (!box) return;
    const idx = CODE_LINES.findIndex((l) => l.num === hud.activeLineNum);
    if (idx < 0) return;
    const lineHeight = 19;
    const targetTop = Math.max(0, idx * lineHeight - box.clientHeight * 0.42);
    box.scrollTo({ top: targetTop, behavior: "smooth" });
  }, [hud.activeLineNum]);

  // 60 FPS animation loop
  useEffect(() => {
    if (!started) return;

    let rafId = 0;
    let lastHudSync = 0;

    const gridLum = new Float32Array(ROWS * COLS);
    const gridR = new Uint8Array(ROWS * COLS);
    const gridG = new Uint8Array(ROWS * COLS);
    const gridB = new Uint8Array(ROWS * COLS);
    const gridChar = new Array<string>(ROWS * COLS).fill(" ");

    const render = (now: number) => {
      const startMs = startMsRef.current ?? now;
      const t = (now - startMs) / 1000;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const scene: SceneName =
        t < T_DRAW ? "spark" : t < T_FILL ? "fill" : t < T_PULSE ? "pulse" : "finale";

      const pDraw = smoothstep(t / T_DRAW);
      const fillF = t < T_FILL ? 0 : smoothstep((t - T_FILL) / 4.0);
      const beat = beatWave(t);
      const kick =
        t > T_PULSE ? 0.04 * Math.exp(-3.5 * (t - T_PULSE)) : 0;
      const heartScale = 1 + 0.055 * beat + kick;
      const cool = 1 - smoothstep((t - T_DRAW) / 0.85);

      gridLum.fill(0);
      gridR.fill(0);
      gridG.fill(0);
      gridB.fill(0);
      gridChar.fill(" ");

      const setCell = (
        r: number,
        c: number,
        lum: number,
        rgb: [number, number, number],
        forcedChar?: string
      ) => {
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
        const idx = r * COLS + c;
        if (lum <= gridLum[idx]) return;
        gridLum[idx] = lum;
        gridR[idx] = rgb[0];
        gridG[idx] = rgb[1];
        gridB[idx] = rgb[2];
        if (forcedChar) {
          gridChar[idx] = forcedChar;
        } else {
          const gIdx = clamp(Math.floor(lum * (GLYPHS.length - 1)), 1, GLYPHS.length - 1);
          gridChar[idx] = GLYPHS[gIdx];
        }
      };

      // Build scaled heart polygon
      const polyNow: [number, number][] = geometry.heartClosed.map(([x, y]) => [
        x * heartScale,
        (y - 8) * heartScale + 8,
      ]);

      // 1) Fill interior liquid + pulse ripples
      const tipY = 248 * heartScale;
      const topY = -212 * heartScale;
      const beatNum = t >= T_FILL ? ((t - T_FILL) * BPM) / 60 : 0;

      for (let r = 0; r < ROWS; r++) {
        const py = (r + 0.5) * 16 - 352;
        for (let c = 0; c < COLS; c++) {
          const px = (c + 0.5) * 8 - 360;
          const inH = pointInHeartPoly(px, py, polyNow);

          if (inH && fillF > 0) {
            const level =
              tipY -
              (tipY - topY + 22) * fillF +
              7 * Math.sin(px / 26 + t * 4) * (1 - fillF);
            if (py >= level) {
              const xNorm = clamp((px + 260) / 520, 0, 1);
              const spec = Math.exp(
                -(((px + 105) / 52) ** 2 + ((py + 87) / 44) ** 2)
              );
              let lum = 0.34 + 0.28 * xNorm + 0.16 * spec;
              if (fillF < 1) {
                lum += 0.38 * Math.exp(-(((py - level) / 9) ** 2));
              }
              lum *= 0.86 + 0.2 * beat;
              setCell(r, c, clamp(lum, 0.2, 0.92), scarletColor(lum, spec * 0.45));
            }
          }

          // Expanding pulse ripples outside heart
          if (!inH && t >= T_FILL) {
            let minD = 999;
            for (let k = 0; k < polyNow.length; k += 4) {
              const dx = px - polyNow[k][0];
              const dy = py - polyNow[k][1];
              const d = Math.hypot(dx, dy);
              if (d < minD) minD = d;
            }
            let ringLum = 0;
            for (let rk = 0; rk < 3; rk++) {
              const age = beatNum - (Math.floor(beatNum) - rk);
              if (beatNum >= rk && age >= 0 && age < 1.9) {
                const wave = Math.exp(-Math.abs(minD - age * 115) / 14);
                ringLum += 0.46 * (1 - age / 1.9) * wave;
              }
            }
            if (ringLum > 0.08) {
              setCell(r, c, clamp(ringLum, 0, 0.85), scarletColor(ringLum, 0.05));
            }
          }
        }
      }

      // 2) Heart curve outline (drawn symmetrically from top dip down to tip)
      const maxHeartIdx = Math.floor(pDraw * (geometry.heartRight.length - 1));
      let headR1: [number, number] | null = null;
      let headL1: [number, number] | null = null;

      for (let i = 0; i <= maxHeartIdx; i++) {
        const th = (i / (geometry.heartRight.length - 1)) * Math.PI;
        const [rx, ry] = heartPoint(th, heartScale);
        const lx = -rx;
        const ly = ry;
        const frac = i / (geometry.heartRight.length - 1);
        const distFromHead = Math.max(0, pDraw - frac);
        const hot = Math.exp(-distFromHead * 11) * cool;
        const lum = clamp(0.76 + 0.24 * hot + 0.14 * beat, 0.4, 1);
        const colR = Math.floor((rx + 360) / 8);
        const rowR = Math.floor((ry + 352) / 16);
        const colL = Math.floor((lx + 360) / 8);
        const rowL = Math.floor((ly + 352) / 16);
        const rgb = scarletColor(lum, hot);
        setCell(rowR, colR, lum, rgb);
        setCell(rowR, colR + 1, lum * 0.72, rgb);
        setCell(rowL, colL, lum, rgb);
        setCell(rowL, colL - 1, lum * 0.72, rgb);
        if (i === maxHeartIdx) {
          headR1 = [rx, ry];
          headL1 = [lx, ly];
        }
      }

      // 3) Infinity curve (Lemniscate of Bernoulli) + orbiting white comets
      const N_INF = geometry.infSamples.length;
      const infLimit = scene === "spark" ? Math.floor(pDraw * N_INF) : N_INF;
      const cometAngle = t >= 3.4 ? (2 * Math.PI * ((t - 3.4) / 3.6)) % (2 * Math.PI) : 0;
      const cometAngle2 = (cometAngle + Math.PI) % (2 * Math.PI);

      for (let i = 0; i < infLimit; i++) {
        const phi = (i / N_INF) * Math.PI * 2;
        const [ix, iy] = geometry.infSamples[i];
        const col = Math.floor((ix + 360) / 8);
        const row = Math.floor((iy + 352) / 16);

        let hot = 0;
        if (scene === "spark") {
          const dist = Math.max(0, pDraw - i / N_INF);
          hot = Math.exp(-dist * 10) * cool;
        } else {
          const d1 = Math.abs(((phi - cometAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          const d2 = Math.abs(((phi - cometAngle2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          hot = Math.max(Math.exp(-d1 * 3.8), Math.exp(-d2 * 3.8));
        }

        const lum = clamp(0.62 + 0.38 * hot, 0.35, 1);
        const rgb = whiteColor(lum, hot);
        setCell(row, col, lum, rgb);
        setCell(row, col + 1, lum * 0.75, rgb);
      }

      // 4) Emit & update flying ASCII sparks / embers
      const sparks = sparksRef.current;
      if (scene === "spark" && pDraw < 0.99 && sparks.length < 75) {
        if (headR1 && Math.random() < 0.65) {
          sparks.push({
            x: headR1[0],
            y: headR1[1],
            vx: (Math.random() - 0.5) * 110,
            vy: (Math.random() - 0.65) * 110,
            life: 0,
            maxLife: 0.45 + Math.random() * 0.5,
            char: Math.random() < 0.5 ? "*" : "+",
            warm: true,
          });
        }
        if (headL1 && Math.random() < 0.65) {
          sparks.push({
            x: headL1[0],
            y: headL1[1],
            vx: (Math.random() - 0.5) * 110,
            vy: (Math.random() - 0.65) * 110,
            life: 0,
            maxLife: 0.45 + Math.random() * 0.5,
            char: Math.random() < 0.5 ? "*" : "°",
            warm: true,
          });
        }
      } else if ((scene === "pulse" || scene === "finale") && sparks.length < 65) {
        if (Math.random() < 0.42) {
          const th = Math.random() * Math.PI * 2;
          const [sx, sy] = heartPoint(th, heartScale);
          sparks.push({
            x: sx,
            y: sy,
            vx: (Math.random() - 0.5) * 45,
            vy: -30 - Math.random() * 65,
            life: 0,
            maxLife: 0.8 + Math.random() * 0.9,
            char: Math.random() < 0.4 ? "·" : Math.random() < 0.7 ? "*" : "+",
            warm: Math.random() < 0.75,
          });
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        const fade = 1 - sp.life / sp.maxLife;
        const c = Math.floor((sp.x + 360) / 8);
        const r = Math.floor((sp.y + 352) / 16);
        const rgb = sp.warm
          ? scarletColor(0.75 * fade, 0.75 * fade)
          : whiteColor(0.8 * fade, 0.5 * fade);
        setCell(r, c, 0.85 * fade, rgb, sp.char);
      }

      // Paint canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(300, Math.round(rect.width * dpr));
        const targetH = Math.max(200, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = "#000000";
          ctx.fillRect(0, 0, rect.width, rect.height);

          const cellW = rect.width / COLS;
          const cellH = rect.height / ROWS;
          const fontSize = Math.max(6.5, Math.min(cellW * 1.48, cellH * 0.92));
          ctx.font = `700 ${fontSize.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          let glyphCount = 0;
          for (let r = 0; r < ROWS; r++) {
            const yPos = (r + 0.5) * cellH;
            for (let c = 0; c < COLS; c++) {
              const idx = r * COLS + c;
              const ch = gridChar[idx];
              if (ch === " ") continue;
              glyphCount++;
              const xPos = (c + 0.5) * cellW;
              const lum = gridLum[idx];
              const color = `rgb(${gridR[idx]},${gridG[idx]},${gridB[idx]})`;
              ctx.fillStyle = color;
              if (lum > 0.72) {
                ctx.shadowColor = color;
                ctx.shadowBlur = 7;
              } else {
                ctx.shadowBlur = 0;
              }
              ctx.fillText(ch, xPos, yPos);
            }
          }

          // Center name: "Juliana" fading in and breathing with the heartbeat
          const nameAlpha = smoothstep((t - 2.2) / 1.4);
          if (nameAlpha > 0.01) {
            const cx = rect.width / 2;
            const cy = rect.height * 0.505;
            const nameScale = 1 + 0.04 * beat;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(nameScale, nameScale);

            const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, Math.min(115, rect.width * 0.25));
            halo.addColorStop(0, `rgba(0, 0, 0, ${0.88 * nameAlpha})`);
            halo.addColorStop(0.6, `rgba(0, 0, 0, ${0.55 * nameAlpha})`);
            halo.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.shadowBlur = 0;
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.ellipse(0, 0, 118, 42, 0, 0, Math.PI * 2);
            ctx.fill();

            const titleSize = Math.max(20, Math.min(34, rect.width * 0.068));
            ctx.font = `700 ${titleSize.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.shadowColor = `rgba(255, 72, 88, ${0.85 * nameAlpha})`;
            ctx.shadowBlur = 16;
            ctx.fillStyle = `rgba(255, 246, 248, ${nameAlpha})`;
            ctx.fillText("Juliana", 0, 0);
            ctx.restore();
          }

          // Sync HUD ~15 times/sec to keep React smooth
          if (now - lastHudSync > 65) {
            lastHudSync = now;
            const laps = t >= 3.4 ? Math.floor((t - 3.4) / 3.6) : 0;
            let line1 = "";
            let activeLineNum = 25;

            if (scene === "spark") {
              const pct = Math.min(100, Math.round(pDraw * 100));
              line1 = `heart ${pct}%  infinity ${pct}%  sparks ${sparks.length}`;
              activeLineNum = t < 2.0 ? 25 : 30;
            } else if (scene === "fill") {
              const pct = Math.min(100, Math.round(fillF * 100));
              line1 = `fill ${pct}%  laps ${laps}  bpm 0`;
              activeLineNum = fillF < 0.5 ? 74 : 78;
            } else if (scene === "pulse") {
              const rings = Math.min(3, Math.max(1, Math.floor(beatNum % 3) + 1));
              line1 = `bpm ${BPM}  rings ${rings}  embers ${sparks.length}`;
              activeLineNum = Math.floor(t) % 2 === 0 ? 88 : 97;
            } else {
              line1 = `bpm ${BPM}  laps ${laps}  sparks ${sparks.length}`;
              activeLineNum = Math.floor(t) % 3 === 0 ? 102 : Math.floor(t) % 3 === 1 ? 138 : 143;
            }

            setHud({
              elapsed: t,
              scene,
              line1,
              glyphs: glyphCount,
              activeLineNum,
            });
          }
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [started, geometry]);

  return (
    <div className="stageShell">
      <audio ref={audioRef} src={audioUrl} loop playsInline preload="auto" />

      <div className="timerBadge">
        <span className={`recDot ${started ? "active" : ""}`} />
        <span>t {hud.elapsed.toFixed(2).padStart(5, "0")}s</span>
      </div>

      <div className="canvasWrap">
        <canvas ref={canvasRef} className="asciiCanvas" />

        {!started && (
          <div className="launchOverlay">
            <div className="launchCard">
              <div className="launchCmd">$ py heartinf.py --for Juliana</div>
              <h1 className="launchTitle">Juliana</h1>
              <p className="launchSub">♪ Lovefool · The Cardigans</p>
              <button type="button" className="launchBtn" onClick={startExperience}>
                ▶ Iniciar com música
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="hudPanel">
        <div className="hudMuted">@heartinf · Juliana · 2026</div>
        <div className="hudLine">{hud.line1}</div>
        <div className="hudLine">
          glyphs {hud.glyphs.toLocaleString("en-US")}  scene {hud.scene}
        </div>
      </div>

      <div className="termBar">
        <div className="termLeft">
          <span className="termPrompt">$</span> py heartinf.py
        </div>
        <div className="termRight">
          <span className="termRunning">{started ? "running · 60 fps" : "ready"}</span>
          {started && (
            <>
              <button type="button" className="termBtn" onClick={toggleMute}>
                {muted ? "♪ off" : "♪ Lovefool"}
              </button>
              <button type="button" className="termBtn" onClick={startExperience} title="Reiniciar">
                ↻
              </button>
            </>
          )}
        </div>
      </div>

      <div ref={codeBoxRef} className="codeWindow">
        {CODE_LINES.map((line) => {
          const isActive = started && line.num === hud.activeLineNum;
          return (
            <div
              key={line.num}
              className={`codeLine ${isActive ? "active" : ""}`}
            >
              <span className="lineNum">{line.num}</span>
              <span className="lineCode">{highlightCodeLine(line.text)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
