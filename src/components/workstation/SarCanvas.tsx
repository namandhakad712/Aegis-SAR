'use client';

/**
 * Tactical SAR canvas renderer — faithful port of the prototype's
 * offscreen ImageData raster + overlay pipeline, adapted to React with a
 * ref-driven imperative draw loop (camera mutations never re-render React).
 *
 * Colormaps, mask overlays, alert bboxes, HUD reticles, drag/wheel/touch
 * navigation and the pixel probe all mirror the verified v2.6 prototype.
 *
 * Interaction-grade hardening (production):
 *  - native non-passive wheel listener (React root registers wheel as
 *    passive, which silently breaks preventDefault + page scroll-jails)
 *  - rAF-coalesced draw scheduling for pan/zoom/touch
 *  - offscreen 19,200-px re-raster runs only when scene/result/layer/overlays
 *    change — never per pointer event
 *  - probe emits only on cell change (no per-mousemove React re-render)
 *  - drag release on window mouseup/blur (no stuck drag outside canvas)
 *  - keyboard probing + zoom (arrow keys, +/-, R) via role="application"
 *  - two-finger pinch zoom on touch, probe cleared on touchend
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  GRID_H,
  GRID_W,
  N_PIX,
  PIXEL_M,
  type Alert,
  type EngineResult,
  type LayerId,
  type Scene,
} from '@/lib/physics/types';

export interface CanvasOverlays {
  alerts: boolean;
  masks: boolean;
  grid: boolean;
}

interface SarCanvasProps {
  scene: Scene;
  result: EngineResult;
  layer: LayerId;
  overlays: CanvasOverlays;
  selectedAlertId: string | null;
  onProbe: (gx: number, gy: number, active: boolean) => void;
  onScaleM: (meters: number) => void;
}

export interface SarCanvasHandle {
  zoomIn(): void;
  zoomOut(): void;
  resetView(): void;
  focusOnAlert(alert: Alert): void;
}

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

const ALERT_COLORS: Record<Alert['alertClass'], string> = {
  SUB_CANOPY_STRUCTURE: '#fb7185',
  LINEAR_CORRIDOR_CUT: '#38bdf8',
  CANOPY_CLEARING_PAD: '#fbbf24',
};

const hexToRgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

function SarCanvasInner(
  { scene, result, layer, overlays, selectedAlertId, onProbe, onScaleM }: SarCanvasProps,
  ref: React.ForwardedRef<SarCanvasHandle>
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const imgDataRef = useRef<ImageData | null>(null);
  const cameraRef = useRef({ zoom: 1, panX: 0, panY: 0, dragging: false, lastX: 0, lastY: 0 });
  const hoverRef = useRef<{ x: number; y: number; active: boolean }>({ x: 80, y: 60, active: false });
  const drawRef = useRef<() => void>(() => {});
  const onScaleMRef = useRef(onScaleM);
  onScaleMRef.current = onScaleM;
  const onProbeRef = useRef(onProbe);
  onProbeRef.current = onProbe;
  const rafRef = useRef(0);
  const animRef = useRef(0);
  const lastProbeRef = useRef(-1);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const monoFontRef = useRef<string | null>(null);

  const getViewportTransform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return { scale: 1, drawW: 1, drawH: 1, offsetX: 0, offsetY: 0 };
    const cw = canvas.width;
    const ch = canvas.height;
    const cam = cameraRef.current;
    const scaleBase = Math.min(cw / GRID_W, ch / GRID_H);
    const scale = scaleBase * cam.zoom;
    const drawW = GRID_W * scale;
    const drawH = GRID_H * scale;
    const offsetX = (cw - drawW) / 2 + cam.panX;
    const offsetY = (ch - drawH) / 2 + cam.panY;
    return { scale, drawW, drawH, offsetX, offsetY };
  }, []);

  const clientToGrid = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { gx: -1, gy: -1 };
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cx = (clientX - rect.left) * dpr;
    const cy = (clientY - rect.top) * dpr;
    const { scale, offsetX, offsetY } = getViewportTransform();
    return { gx: (cx - offsetX) / scale, gy: (cy - offsetY) / scale };
  }, [getViewportTransform]);

  /** Coalesce high-frequency redraws into one animation frame. */
  const scheduleDraw = useCallback(() => {
    if (rafRef.current === 0) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        drawRef.current();
      });
    }
  }, []);

  const cancelCameraAnim = useCallback(() => {
    if (animRef.current !== 0) {
      cancelAnimationFrame(animRef.current);
      animRef.current = 0;
    }
  }, []);

  /** Per-pixel offscreen raster: layer colormap + gate masks + alert tint. */
  const renderOffscreenLayer = useCallback(() => {
    let off = offRef.current;
    if (!off) {
      off = document.createElement('canvas');
      off.width = GRID_W;
      off.height = GRID_H;
      offRef.current = off;
      imgDataRef.current = off.getContext('2d')!.createImageData(GRID_W, GRID_H);
    }
    const offCtx = off.getContext('2d')!;
    const imgData = imgDataRef.current!;
    const data = imgData.data;

    for (let i = 0; i < N_PIX; i++) {
      let r = 0, g = 0, b = 0;

      if (layer === 'L_GCOV_HH') {
        const t = (result.rawLhh[i] + 18) / 16;
        r = clampByte(t * 90); g = clampByte(t * 215); b = clampByte(t * 255);
      } else if (layer === 'L_GCOV_HV') {
        const t = (result.rawLhv[i] + 22) / 14;
        r = clampByte(t * 60); g = clampByte(t * 235); b = clampByte(t * 145);
      } else if (layer === 'S_MCHI_VOL') {
        const t = (result.rawSvol[i] + 20) / 15;
        r = clampByte(t * 195); g = clampByte(t * 105); b = clampByte(t * 255);
      } else if (layer === 'GUNW_COH_20M') {
        const c = result.rawCoh[i];
        if (c < 0.45) {
          const t = c / 0.45;
          r = clampByte(40 + t * 190); g = clampByte(15 + t * 55); b = clampByte(45 + t * 30);
        } else {
          const t = (c - 0.45) / 0.55;
          r = clampByte(230 - t * 160); g = clampByte(70 + t * 180); b = clampByte(75 + t * 155);
        }
      } else if (layer === 'Z_DIVERGENCE') {
        const z = result.zDiv[i];
        if (z >= 0) {
          const t = Math.min(1, z / 4.2);
          r = clampByte(22 + t * 233); g = clampByte(28 + t * 40); b = clampByte(42 + t * 50);
        } else {
          const t = Math.min(1, -z / 4.2);
          r = clampByte(22 + t * 15); g = clampByte(28 + t * 165); b = clampByte(42 + t * 210);
        }
      } else if (layer === 'OPTICAL_CLOUD') {
        const cloud = scene.cloudMask[i];
        let fr = 24, fg = 58, fb = 34;
        if (scene.isWater[i]) { fr = 18; fg = 42; fb = 76; }
        else if (scene.isOsmRoad[i]) { fr = 95; fg = 92; fb = 84; }
        const alpha = Math.min(1, Math.max(0, (cloud - 0.12) * 1.38));
        r = clampByte(fr * (1 - alpha) + 236 * alpha);
        g = clampByte(fg * (1 - alpha) + 242 * alpha);
        b = clampByte(fb * (1 - alpha) + 248 * alpha);
      } else {
        // FUSED_ISR tactical false-color composite
        const rn = Math.min(1, Math.max(0, (result.rawLhh[i] + 17) / 14));
        const gn = Math.min(1, Math.max(0, (result.rawLhv[i] + 21) / 12));
        const bn = Math.min(1, Math.max(0, (result.rawSvol[i] + 19) / 14));
        r = clampByte(18 + rn * 185);
        g = clampByte(26 + gn * 155 + bn * 30);
        b = clampByte(38 + bn * 145);
      }

      if (overlays.masks && layer !== 'OPTICAL_CLOUD') {
        if (result.deadGapMask[i]) {
          const stripe = ((i % GRID_W) + ((i / GRID_W) | 0)) % 2 === 0;
          r = stripe ? 140 : 25; g = stripe ? 90 : 20; b = 15;
        } else if (scene.isLayover[i]) {
          r = clampByte(r * 0.45 + 65); g = clampByte(g * 0.45 + 50); b = clampByte(b * 0.45 + 55);
        } else if (scene.isOsmRoad[i]) {
          r = clampByte(r * 0.4 + 90); g = clampByte(g * 0.4 + 95); b = clampByte(b * 0.4 + 105);
        } else if (scene.isCropland[i]) {
          r = clampByte(r * 0.55 + 45); g = clampByte(g * 0.55 + 65); b = clampByte(b * 0.55 + 25);
        }
      }

      if (overlays.alerts && layer !== 'OPTICAL_CLOUD' && result.finalCls[i] > 0) {
        if (result.finalCls[i] === 1) { r = 244; g = 63; b = 94; }
        else { r = 251; g = 191; b = 36; }
      }

      const p4 = i * 4;
      data[p4] = r; data[p4 + 1] = g; data[p4 + 2] = b; data[p4 + 3] = 255;
    }
    offCtx.putImageData(imgData, 0, 0);
  }, [scene, result, layer, overlays]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = wrap.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const targetW = Math.max(300, Math.floor(rect.width * dpr));
      const targetH = Math.max(260, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const { scale, drawW, drawH, offsetX, offsetY } = getViewportTransform();
      ctx.imageSmoothingEnabled = false;
      const off = offRef.current;
      if (off) ctx.drawImage(off, offsetX, offsetY, drawW, drawH);

      if (overlays.grid) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = Math.max(1, dpr);
        const stepPx = 20; // 400 m grid cells
        ctx.beginPath();
        for (let gx = 0; gx <= GRID_W; gx += stepPx) {
          const sx = offsetX + gx * scale;
          ctx.moveTo(sx, offsetY);
          ctx.lineTo(sx, offsetY + drawH);
        }
        for (let gy = 0; gy <= GRID_H; gy += stepPx) {
          const sy = offsetY + gy * scale;
          ctx.moveTo(offsetX, sy);
          ctx.lineTo(offsetX + drawW, sy);
        }
        ctx.stroke();
      }

      // HUD typography follows the app's real mono stack (Geist Mono), not a
      // hard-coded family that may never load.
      if (!monoFontRef.current) {
        monoFontRef.current = getComputedStyle(canvas).fontFamily || 'ui-monospace, monospace';
      }
      const monoFont = monoFontRef.current;

      if (overlays.alerts && layer !== 'OPTICAL_CLOUD') {
        for (const alert of result.alerts) {
          const isSelected = alert.id === selectedAlertId;
          const pad = 2.2;
          const bx = offsetX + (alert.bbox.minX - pad) * scale;
          const by = offsetY + (alert.bbox.minY - pad) * scale;
          const bw = (alert.bbox.maxX - alert.bbox.minX + 1 + pad * 2) * scale;
          const bh = (alert.bbox.maxY - alert.bbox.minY + 1 + pad * 2) * scale;
          const color = ALERT_COLORS[alert.alertClass];

          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = (isSelected ? 2.6 : 1.6) * dpr;
          if (!isSelected) ctx.setLineDash([5 * dpr, 3 * dpr]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);
          if (isSelected) {
            // selection fill inherits the alert class color, not a fixed rose
            ctx.fillStyle = hexToRgba(color, 0.08);
            ctx.fillRect(bx, by, bw, bh);
          }

          const tag = `${alert.id} • ${alert.alertClass.replace(/_/g, ' ')} (${alert.confidence}%)`;
          ctx.font = `600 ${Math.round(10 * dpr)}px ${monoFont}`;
          const textW = ctx.measureText(tag).width + 10 * dpr;
          const tagH = 16 * dpr;
          const tagX = Math.max(offsetX + 4, Math.min(offsetX + drawW - textW - 4, bx));
          const tagY = Math.max(offsetY + 4, by - tagH - 4 * dpr);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
          ctx.fillRect(tagX, tagY, textW, tagH);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1 * dpr;
          ctx.strokeRect(tagX, tagY, textW, tagH);
          ctx.fillStyle = color;
          ctx.fillText(tag, tagX + 5 * dpr, tagY + 11.5 * dpr);
          ctx.restore();
        }
      }

      if (layer === 'OPTICAL_CLOUD') {
        ctx.save();
        const msg = 'OPTICAL BLIND: 92% MONSOON CLOUD DECK — SWITCH TO L+S NISAR';
        ctx.font = `700 ${Math.round(11 * dpr)}px ${monoFont}`;
        const tw = ctx.measureText(msg).width + 24 * dpr;
        const th = 26 * dpr;
        const mx = (canvas.width - tw) / 2;
        const my = (canvas.height - th) / 2;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(mx, my, tw, th);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeRect(mx, my, tw, th);
        ctx.fillStyle = '#fde68a';
        ctx.fillText(msg, mx + 12 * dpr, my + 17 * dpr);
        ctx.restore();
      }

      if (hoverRef.current.active) {
        const hx = offsetX + (hoverRef.current.x + 0.5) * scale;
        const hy = offsetY + (hoverRef.current.y + 0.5) * scale;
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.75)';
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath();
        ctx.moveTo(hx - 10 * dpr, hy);
        ctx.lineTo(hx + 10 * dpr, hy);
        ctx.moveTo(hx, hy - 10 * dpr);
        ctx.lineTo(hx, hy + 10 * dpr);
        ctx.stroke();
        ctx.restore();
      }

      onScaleMRef.current(Math.round((48 * dpr / scale) * PIXEL_M));
    } catch (err) {
      console.error('Canvas render error:', err);
    }
  }, [getViewportTransform, result, overlays, layer, selectedAlertId]);

  // Keep the latest draw closure available to imperative handlers.
  useEffect(() => {
    drawRef.current = draw;
    drawRef.current();
  }, [draw]);

  // Offscreen 19,200-px re-raster runs only when the raster inputs change —
  // never per pointer event.
  useEffect(() => {
    renderOffscreenLayer();
    drawRef.current();
  }, [renderOffscreenLayer]);

  // ResizeObserver keeps the raster crisp through layout changes.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => drawRef.current());
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // rAF + animation cleanup on unmount.
  useEffect(
    () => () => {
      if (rafRef.current !== 0) cancelAnimationFrame(rafRef.current);
      if (animRef.current !== 0) cancelAnimationFrame(animRef.current);
    },
    []
  );

  // Native non-passive wheel listener — React 19 registers wheel as passive
  // at the root, so onWheel preventDefault is a silent no-op and the page
  // scrolls while zooming.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelCameraAnim();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      cameraRef.current.zoom = Math.min(5.5, Math.max(0.8, cameraRef.current.zoom * factor));
      scheduleDraw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [cancelCameraAnim, scheduleDraw]);

  // Drag release outside the canvas (window-level mouseup + blur).
  useEffect(() => {
    const stop = () => {
      cameraRef.current.dragging = false;
    };
    window.addEventListener('mouseup', stop);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('blur', stop);
    };
  }, []);

  const emitProbe = useCallback(
    (gx: number, gy: number, active: boolean) => {
      const pi = active ? gy * GRID_W + gx : -1;
      if (pi !== lastProbeRef.current) {
        lastProbeRef.current = pi;
        onProbeRef.current(gx, gy, active);
      }
    },
    []
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn() {
        cancelCameraAnim();
        cameraRef.current.zoom = Math.min(5, cameraRef.current.zoom * 1.3);
        drawRef.current();
      },
      zoomOut() {
        cancelCameraAnim();
        cameraRef.current.zoom = Math.max(0.8, cameraRef.current.zoom / 1.3);
        drawRef.current();
      },
      resetView() {
        cancelCameraAnim();
        cameraRef.current.zoom = 1.0;
        cameraRef.current.panX = 0;
        cameraRef.current.panY = 0;
        drawRef.current();
      },
      focusOnAlert(alert: Alert) {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const scaleBase = Math.min(canvas.width / GRID_W, canvas.height / GRID_H);
        const zoom = 2.0;
        const scale = scaleBase * zoom;
        const target = {
          zoom,
          panX: (GRID_W / 2 - alert.centroid.px) * scale,
          panY: (GRID_H / 2 - alert.centroid.py) * scale,
        };
        // Camera lerp (350 ms ease-out) — tactical glide instead of teleport.
        cancelCameraAnim();
        const cam = cameraRef.current;
        const start = { zoom: cam.zoom, panX: cam.panX, panY: cam.panY };
        const t0 = performance.now();
        const step = () => {
          const t = Math.min(1, (performance.now() - t0) / 350);
          const e = 1 - Math.pow(1 - t, 3);
          cam.zoom = start.zoom + (target.zoom - start.zoom) * e;
          cam.panX = start.panX + (target.panX - start.panX) * e;
          cam.panY = start.panY + (target.panY - start.panY) * e;
          drawRef.current();
          animRef.current = t < 1 ? requestAnimationFrame(step) : 0;
        };
        animRef.current = requestAnimationFrame(step);
      },
    }),
    [cancelCameraAnim]
  );

  /* ----------------------------- interactions ---------------------------- */

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const dpr = window.devicePixelRatio || 1;
      const cam = cameraRef.current;
      if (cam.dragging) {
        cancelCameraAnim();
        cam.panX += (e.clientX - cam.lastX) * dpr;
        cam.panY += (e.clientY - cam.lastY) * dpr;
        cam.lastX = e.clientX;
        cam.lastY = e.clientY;
        scheduleDraw();
      }
      const { gx, gy } = clientToGrid(e.clientX, e.clientY);
      if (gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_H) {
        hoverRef.current = { x: Math.floor(gx), y: Math.floor(gy), active: true };
        emitProbe(Math.floor(gx), Math.floor(gy), true);
        scheduleDraw();
      }
    },
    [clientToGrid, emitProbe, scheduleDraw, cancelCameraAnim]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return; // pan on primary button only
      cancelCameraAnim();
      const cam = cameraRef.current;
      cam.dragging = true;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
    },
    [cancelCameraAnim]
  );

  const handleMouseUp = useCallback(() => {
    cameraRef.current.dragging = false;
  }, []);

  const handleMouseLeave = useCallback(() => {
    hoverRef.current.active = false;
    emitProbe(0, 0, false);
    scheduleDraw();
  }, [emitProbe, scheduleDraw]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      const step = e.shiftKey ? 5 : 1;
      const h = hoverRef.current;
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          h.x = Math.max(0, h.x - step);
          break;
        case 'ArrowRight':
          e.preventDefault();
          h.x = Math.min(GRID_W - 1, h.x + step);
          break;
        case 'ArrowUp':
          e.preventDefault();
          h.y = Math.max(0, h.y - step);
          break;
        case 'ArrowDown':
          e.preventDefault();
          h.y = Math.min(GRID_H - 1, h.y + step);
          break;
        case '+':
        case '=':
          e.preventDefault();
          cameraRef.current.zoom = Math.min(5, cameraRef.current.zoom * 1.3);
          drawRef.current();
          return;
        case '-':
        case '_':
          e.preventDefault();
          cameraRef.current.zoom = Math.max(0.8, cameraRef.current.zoom / 1.3);
          drawRef.current();
          return;
        case '0':
        case 'r':
        case 'R':
          e.preventDefault();
          cameraRef.current.zoom = 1;
          cameraRef.current.panX = 0;
          cameraRef.current.panY = 0;
          drawRef.current();
          return;
        default:
          return;
      }
      h.active = true;
      emitProbe(h.x, h.y, true);
      drawRef.current();
    },
    [emitProbe]
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLCanvasElement>) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        const cam = cameraRef.current;
        cam.dragging = true;
        cam.lastX = t.clientX;
        cam.lastY = t.clientY;
        const { gx, gy } = clientToGrid(t.clientX, t.clientY);
        if (gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_H) {
          hoverRef.current = { x: Math.floor(gx), y: Math.floor(gy), active: true };
          emitProbe(Math.floor(gx), Math.floor(gy), true);
          scheduleDraw();
        }
      } else if (e.touches.length === 2) {
        // pinch begin: remember span + zoom snapshot, suspend pan
        const [a, b] = [e.touches[0], e.touches[1]];
        cameraRef.current.dragging = false;
        pinchRef.current = {
          dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
          zoom: cameraRef.current.zoom,
        };
      }
    },
    [clientToGrid, emitProbe, scheduleDraw]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLCanvasElement>) => {
      const cam = cameraRef.current;
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (pinchRef.current.dist > 0) {
          cam.zoom = Math.min(
            5.5,
            Math.max(0.8, pinchRef.current.zoom * (dist / pinchRef.current.dist))
          );
          scheduleDraw();
        }
        return;
      }
      if (cam.dragging && e.touches.length === 1) {
        e.preventDefault();
        const t = e.touches[0];
        const dpr = window.devicePixelRatio || 1;
        cam.panX += (t.clientX - cam.lastX) * dpr;
        cam.panY += (t.clientY - cam.lastY) * dpr;
        cam.lastX = t.clientX;
        cam.lastY = t.clientY;
        scheduleDraw();
      }
    },
    [scheduleDraw]
  );

  const handleTouchEnd = useCallback(() => {
    cameraRef.current.dragging = false;
    pinchRef.current = null;
    // clear the sticky probe readout on touch release
    hoverRef.current.active = false;
    emitProbe(0, 0, false);
    scheduleDraw();
  }, [emitProbe, scheduleDraw]);

  return (
    <div
      ref={wrapRef}
      className="relative flex-1 bg-black overflow-hidden cursor-crosshair select-none min-h-[340px] viewport-grain viewport-scan"
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full touch-none font-mono"
        tabIndex={0}
        role="application"
        aria-label="Dual-band SAR viewport: arrow keys move the pixel probe, Shift+arrows move faster, plus and minus zoom, R resets the view"
        onKeyDown={handleKeyDown}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      />
    </div>
  );
}

const SarCanvas = forwardRef<SarCanvasHandle, SarCanvasProps>(SarCanvasInner);
export default SarCanvas;
