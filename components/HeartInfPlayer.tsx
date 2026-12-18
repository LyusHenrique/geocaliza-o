"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const LOVE_ME_FALLBACK_URL =
  "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/v4/13/85/3e/13853e4d-07d2-34f8-05de-23d147ae3ffa/mzaf_3831690618780336979.plus.aac.p.m4a";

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

const COMPLIMENTS = [
  "seu sorriso ilumina tudo",
  "você é incrível",
  "linda por dentro e por fora",
  "meu lugar favorito é você",
  "seu olhar tem paz",
  "encantadora em cada detalhe",
  "você faz tudo ficar melhor",
  "seu jeito é único",
  "pura luz",
  "meu coração é seu",
  "você é inesquecível",
  "a mais linda do mundo",
  "te admiro demais",
  "você transforma meus dias",
  "doce e intensa na medida certa",
  "impossível não sorrir com você",
];

type FloatingCompliment = {
  text: string;
  xNorm: number;
  yNorm: number;
  vyNorm: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  life: number;
  maxLife: number;
  scale: number;
  warm: boolean;
};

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

export default function HeartInfPlayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startMsRef = useRef<number | null>(null);
  const sparksRef = useRef<SparkParticle[]>([]);
  const complimentsRef = useRef<FloatingCompliment[]>([]);
  const nextComplimentAtRef = useRef<number>(2.6);
  const complimentIdxRef = useRef<number>(0);
  const lastFrameRef = useRef<number>(0);

  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioUrl, setAudioUrl] = useState(LOVE_ME_FALLBACK_URL);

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

  // Refresh official iTunes Love Me (JMSN) preview URL silently on mount
  useEffect(() => {
    fetch("https://itunes.apple.com/search?term=Love+Me+JMSN&media=music&entity=song&limit=5")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const results = Array.isArray(d?.results) ? d.results : [];
        const match =
          results.find(
            (r: { artistName?: string; trackName?: string; previewUrl?: string }) =>
              typeof r?.previewUrl === "string" &&
              /jmsn/i.test(r.artistName ?? "") &&
              /love me/i.test(r.trackName ?? "")
          ) ?? results[0];
        const preview = match?.previewUrl;
        if (typeof preview === "string" && preview.startsWith("https://")) {
          setAudioUrl(preview);
        }
      })
      .catch(() => {});
  }, []);

  const startExperience = useCallback(async () => {
    sparksRef.current = [];
    complimentsRef.current = [];
    nextComplimentAtRef.current = 2.6;
    complimentIdxRef.current = 0;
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

  // 60 FPS animation loop
  useEffect(() => {
    if (!started) return;

    let rafId = 0;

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

          const aspect = (COLS * 8) / (ROWS * 16);
          const drawW = Math.min(rect.width, rect.height * aspect);
          const drawH = drawW / aspect;
          const offsetX = (rect.width - drawW) / 2;
          const offsetY = (rect.height - drawH) / 2;
          const cellW = drawW / COLS;
          const cellH = drawH / ROWS;
          const fontSize = Math.max(6.5, Math.min(cellW * 1.48, cellH * 0.92));
          ctx.font = `700 ${fontSize.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          for (let r = 0; r < ROWS; r++) {
            const yPos = offsetY + (r + 0.5) * cellH;
            for (let c = 0; c < COLS; c++) {
              const idx = r * COLS + c;
              const ch = gridChar[idx];
              if (ch === " ") continue;
              const xPos = offsetX + (c + 0.5) * cellW;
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

          // Floating romantic compliments around the scene
          const compliments = complimentsRef.current;
          if (t >= nextComplimentAtRef.current) {
            nextComplimentAtRef.current = t + 1.25 + Math.random() * 0.55;
            if (compliments.length < 5) {
              const text =
                COMPLIMENTS[complimentIdxRef.current++ % COMPLIMENTS.length];
              const isPortrait = rect.height > rect.width * 1.15;
              const candidates: [number, number][] = [];

              for (let k = 0; k < 6; k++) {
                if (isPortrait) {
                  const topBand = k % 2 === 0;
                  candidates.push([
                    0.2 + Math.random() * 0.6,
                    topBand
                      ? 0.1 + Math.random() * 0.14
                      : 0.78 + Math.random() * 0.12,
                  ]);
                } else {
                  const zone = k % 4;
                  if (zone === 0) {
                    candidates.push([
                      0.08 + Math.random() * 0.16,
                      0.18 + Math.random() * 0.68,
                    ]);
                  } else if (zone === 1) {
                    candidates.push([
                      0.76 + Math.random() * 0.16,
                      0.18 + Math.random() * 0.68,
                    ]);
                  } else if (zone === 2) {
                    candidates.push([
                      0.22 + Math.random() * 0.56,
                      0.09 + Math.random() * 0.09,
                    ]);
                  } else {
                    candidates.push([
                      0.22 + Math.random() * 0.56,
                      0.85 + Math.random() * 0.08,
                    ]);
                  }
                }
              }

              let bestPos = candidates[0];
              let bestDist = -1;
              for (const cand of candidates) {
                let minDist = 999;
                for (const item of compliments) {
                  const d = Math.hypot(cand[0] - item.xNorm, cand[1] - item.yNorm);
                  if (d < minDist) minDist = d;
                }
                if (minDist > bestDist) {
                  bestDist = minDist;
                  bestPos = cand;
                }
              }

              compliments.push({
                text,
                xNorm: bestPos[0],
                yNorm: bestPos[1],
                vyNorm: -(0.016 + Math.random() * 0.014),
                swayAmp: 8 + Math.random() * 12,
                swayFreq: 0.65 + Math.random() * 0.55,
                phase: Math.random() * Math.PI * 2,
                life: 0,
                maxLife: 6.2 + Math.random() * 2.6,
                scale: 0.9 + Math.random() * 0.18,
                warm: Math.random() < 0.6,
              });
            }
          }

          ctx.save();
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          for (let i = compliments.length - 1; i >= 0; i--) {
            const item = compliments[i];
            item.life += dt;
            item.yNorm += item.vyNorm * dt;
            if (item.life >= item.maxLife || item.yNorm < 0.03) {
              compliments.splice(i, 1);
              continue;
            }
            const p = item.life / item.maxLife;
            const fadeIn = smoothstep(p / 0.18);
            const fadeOut = smoothstep((1 - p) / 0.24);
            const alpha = 0.78 * fadeIn * fadeOut * (0.9 + 0.1 * beat);
            const size = clamp(rect.width * 0.032, 11.5, 16) * item.scale;
            ctx.font = `500 ${size.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`;
            const halfW = ctx.measureText(item.text).width / 2;
            const rawX =
              item.xNorm * rect.width +
              Math.sin(item.life * item.swayFreq + item.phase) * item.swayAmp;
            const x = clamp(
              rawX,
              halfW + 16,
              Math.max(halfW + 16, rect.width - halfW - 16)
            );
            const y = item.yNorm * rect.height;
            ctx.fillStyle = item.warm
              ? `rgba(255, 214, 222, ${alpha})`
              : `rgba(244, 240, 245, ${alpha})`;
            ctx.shadowColor = item.warm
              ? `rgba(224, 40, 46, ${0.55 * alpha})`
              : `rgba(255, 130, 150, ${0.45 * alpha})`;
            ctx.shadowBlur = 10;
            ctx.fillText(item.text, x, y);
          }
          ctx.restore();

          // Center name: "Juliana" fading in and breathing with the heartbeat
          const nameAlpha = smoothstep((t - 2.2) / 1.4);
          if (nameAlpha > 0.01) {
            const cx = rect.width / 2;
            const cy = offsetY + drawH * 0.505;
            const nameScale = 1 + 0.04 * beat;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(nameScale, nameScale);

            const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, Math.min(130, drawW * 0.25));
            halo.addColorStop(0, `rgba(0, 0, 0, ${0.88 * nameAlpha})`);
            halo.addColorStop(0.6, `rgba(0, 0, 0, ${0.55 * nameAlpha})`);
            halo.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.shadowBlur = 0;
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.ellipse(0, 0, 118, 42, 0, 0, Math.PI * 2);
            ctx.fill();

            const titleSize = Math.max(22, Math.min(42, drawW * 0.068));
            ctx.font = `700 ${titleSize.toFixed(1)}px "JetBrains Mono", ui-monospace, monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.shadowColor = `rgba(255, 72, 88, ${0.85 * nameAlpha})`;
            ctx.shadowBlur = 16;
            ctx.fillStyle = `rgba(255, 246, 248, ${nameAlpha})`;
            ctx.fillText("Juliana", 0, 0);
            ctx.restore();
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

      <div className="canvasWrap">
        <canvas ref={canvasRef} className="asciiCanvas" />

        {!started && (
          <div className="launchOverlay">
            <div className="launchCard">
              <h1 className="launchTitle">Juliana</h1>
              <p className="launchSub">♪ Love Me · JMSN</p>
              <button type="button" className="launchBtn" onClick={startExperience}>
                ▶ Iniciar com música
              </button>
            </div>
          </div>
        )}
      </div>

      {started && (
        <div className="controlsBar">
          <button type="button" className="ctrlBtn" onClick={toggleMute}>
            {muted ? "♪ off" : "♪ Love Me"}
          </button>
          <button type="button" className="ctrlBtn" onClick={startExperience} title="Reiniciar">
            ↻
          </button>
        </div>
      )}
    </div>
  );
}
