import { useEffect, useRef } from 'react';

const WIDTH = 320;
const HEIGHT = 180;
const DUST_COUNT = 42;

function createCorridorBaseCanvas() {
  const off = document.createElement('canvas');
  off.width = WIDTH;
  off.height = HEIGHT;
  const ctx = off.getContext('2d');

  // Deep fog core offset slightly right so left-aligned menu reads cleanly in shadow
  const vx = Math.round(WIDTH * 0.64);
  const vy = Math.round(HEIGHT * 0.47);

  ctx.fillStyle = '#040405';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Far recessed corridor opening
  const fogGrad = ctx.createRadialGradient(vx, vy, 4, vx, vy, 96);
  fogGrad.addColorStop(0, '#020203');
  fogGrad.addColorStop(0.55, '#09090b');
  fogGrad.addColorStop(1, '#040406');
  ctx.fillStyle = fogGrad;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Ceiling slab
  ctx.fillStyle = '#0d0e11';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(WIDTH, 0);
  ctx.lineTo(vx + 22, vy - 18);
  ctx.lineTo(vx - 22, vy - 18);
  ctx.closePath();
  ctx.fill();

  // Floor slab
  ctx.fillStyle = '#0a0b0d';
  ctx.beginPath();
  ctx.moveTo(0, HEIGHT);
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.lineTo(vx + 22, vy + 24);
  ctx.lineTo(vx - 22, vy + 24);
  ctx.closePath();
  ctx.fill();

  // Left concrete wall (kept deep in shadow behind UI text)
  const leftGrad = ctx.createLinearGradient(0, 0, vx - 22, 0);
  leftGrad.addColorStop(0, '#0c0c0e');
  leftGrad.addColorStop(0.65, '#09090b');
  leftGrad.addColorStop(1, '#030304');
  ctx.fillStyle = leftGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(vx - 22, vy - 18);
  ctx.lineTo(vx - 22, vy + 24);
  ctx.lineTo(0, HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Right concrete wall
  const rightGrad = ctx.createLinearGradient(WIDTH, 0, vx + 22, 0);
  rightGrad.addColorStop(0, '#141518');
  rightGrad.addColorStop(0.6, '#0d0d10');
  rightGrad.addColorStop(1, '#030304');
  ctx.fillStyle = rightGrad;
  ctx.beginPath();
  ctx.moveTo(WIDTH, 0);
  ctx.lineTo(vx + 22, vy - 18);
  ctx.lineTo(vx + 22, vy + 24);
  ctx.lineTo(WIDTH, HEIGHT);
  ctx.closePath();
  ctx.fill();

  // Concrete pillar ribs & perspective wall seams
  const depths = [0.16, 0.34, 0.54, 0.72, 0.86];
  for (let i = 0; i < depths.length; i += 1) {
    const t = depths[i];
    const lx = Math.round(t * (vx - 22));
    const rx = Math.round(WIDTH - t * (WIDTH - (vx + 22)));
    const topY = Math.round(t * (vy - 18));
    const botY = Math.round(HEIGHT - t * (HEIGHT - (vy + 24)));
    const alpha = (1 - t) * 0.45;

    ctx.strokeStyle = `rgba(38, 36, 34, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lx, topY);
    ctx.lineTo(lx, botY);
    ctx.moveTo(rx, topY);
    ctx.lineTo(rx, botY);
    ctx.stroke();

    // Floor slab joints
    ctx.strokeStyle = `rgba(28, 28, 32, ${(alpha * 0.7).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(lx, botY);
    ctx.lineTo(rx, botY);
    ctx.stroke();
  }

  // Overhead conduit pipe running toward the far doorway
  ctx.strokeStyle = 'rgba(42, 42, 46, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(Math.round(WIDTH * 0.56), 0);
  ctx.lineTo(vx - 6, vy - 18);
  ctx.stroke();

  // Heavy outer vignette baked into base layer
  const vig = ctx.createRadialGradient(vx, vy, 38, vx, vy, WIDTH * 0.75);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.62, 'rgba(2, 2, 3, 0.48)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.94)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  return off;
}

function createOverlayCanvas() {
  const off = document.createElement('canvas');
  off.width = WIDTH;
  off.height = HEIGHT;
  const ctx = off.getContext('2d');

  // CRT scanlines every 2 pixels
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  for (let y = 0; y < HEIGHT; y += 2) {
    ctx.fillRect(0, y, WIDTH, 1);
  }

  // Deep left-side readability shadow & edge vignette
  const leftShadow = ctx.createLinearGradient(0, 0, WIDTH * 0.6, 0);
  leftShadow.addColorStop(0, 'rgba(3, 3, 4, 0.76)');
  leftShadow.addColorStop(0.65, 'rgba(3, 3, 4, 0.35)');
  leftShadow.addColorStop(1, 'rgba(3, 3, 4, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  return off;
}

/**
 * Full-bleed low-res PS1 concrete corridor canvas for the Title Screen.
 * Uses pre-baked layers and pre-allocated dust motes with zero per-frame allocations.
 */
export function TitleBackdrop() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return undefined;

    const baseLayer = createCorridorBaseCanvas();
    const overlayLayer = createOverlayCanvas();

    const vx = Math.round(WIDTH * 0.64);
    const vy = Math.round(HEIGHT * 0.47);
    const bulbX = vx - 2;
    const bulbY = Math.round(HEIGHT * 0.21);

    const dust = [];
    for (let i = 0; i < DUST_COUNT; i += 1) {
      dust.push({
        x: Math.random() * WIDTH,
        y: Math.random() * HEIGHT,
        vx: -2.2 + Math.random() * 4.4,
        vy: -3.5 - Math.random() * 4.5,
        size: Math.random() < 0.75 ? 1 : 2,
        phase: Math.random() * Math.PI * 2,
      });
    }

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const render = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;
      elapsed += dt;

      // Deterministic erratic fluorescent flicker with brief dark dropouts
      const waveA = Math.sin(elapsed * 2.1);
      const waveB = Math.sin(elapsed * 17.3);
      const waveC = Math.sin(elapsed * 41.7);
      const outage = Math.sin(elapsed * 0.55) < -0.68;
      let light = outage
        ? 0.08 + Math.max(0, waveC) * 0.14
        : 0.58 + waveA * 0.14 + waveB * 0.08;
      if (waveC > 0.91 && Math.sin(elapsed * 3.7) > 0.2) {
        light *= 0.22;
      }
      light = Math.max(0.06, Math.min(1, light));

      // Draw static baked corridor
      ctx.drawImage(baseLayer, 0, 0);

      // Flickering fluorescent ceiling light & hallway wash
      const halo = ctx.createRadialGradient(
        bulbX,
        bulbY,
        2,
        bulbX,
        bulbY + 14,
        92,
      );
      halo.addColorStop(0, `rgba(218, 214, 198, ${(light * 0.36).toFixed(3)})`);
      halo.addColorStop(
        0.38,
        `rgba(145, 138, 122, ${(light * 0.14).toFixed(3)})`,
      );
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      // Subtle floor puddle sheen beneath fixture
      const floorGlow = ctx.createRadialGradient(
        bulbX,
        HEIGHT * 0.74,
        4,
        bulbX,
        HEIGHT * 0.74,
        58,
      );
      floorGlow.addColorStop(
        0,
        `rgba(182, 178, 162, ${(light * 0.12).toFixed(3)})`,
      );
      floorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = floorGlow;
      ctx.fillRect(
        0,
        Math.round(HEIGHT * 0.5),
        WIDTH,
        Math.round(HEIGHT * 0.5),
      );

      // Ceiling fluorescent tube bar
      ctx.fillStyle = `rgba(232, 228, 216, ${(0.22 + light * 0.72).toFixed(2)})`;
      ctx.fillRect(bulbX - 11, bulbY, 22, 2);

      // Distant Stalker eyes emerge in deep darkness and vanish when light surges
      const stalkerCycle = (elapsed * 0.13) % 1;
      const stalkerWindow =
        stalkerCycle > 0.42 && stalkerCycle < 0.86 && light < 0.45;
      if (stalkerWindow) {
        const edge = Math.sin(((stalkerCycle - 0.42) / 0.44) * Math.PI);
        const eyeAlpha = Math.min(0.88, edge * (1.15 - light * 1.4));
        if (eyeAlpha > 0.04) {
          const eyeY = vy + Math.sin(elapsed * 1.6) * 0.6;
          ctx.fillStyle = `rgba(180, 42, 34, ${(eyeAlpha * 0.35).toFixed(2)})`;
          ctx.fillRect(vx - 6, eyeY - 2, 4, 4);
          ctx.fillRect(vx + 2, eyeY - 2, 4, 4);

          ctx.fillStyle = `rgba(235, 224, 190, ${eyeAlpha.toFixed(2)})`;
          ctx.fillRect(vx - 5, eyeY - 1, 2, 2);
          ctx.fillRect(vx + 3, eyeY - 1, 2, 2);
        }
      }

      // Drifting dust motes caught in the dim cone
      for (let i = 0; i < DUST_COUNT; i += 1) {
        const p = dust[i];
        p.x += (p.vx + Math.sin(elapsed + p.phase) * 1.2) * dt;
        p.y += p.vy * dt;
        if (p.y < -2) {
          p.y = HEIGHT + 2;
          p.x = Math.random() * WIDTH;
        }
        if (p.x < -2) p.x = WIDTH + 2;
        if (p.x > WIDTH + 2) p.x = -2;

        const dx = p.x - bulbX;
        const dy = p.y - (bulbY + 28);
        const distSq = dx * dx + dy * dy;
        const prox = Math.max(0.08, 1 - distSq / 15000);
        const moteAlpha = prox * (0.12 + light * 0.28);
        ctx.fillStyle = `rgba(218, 212, 196, ${moteAlpha.toFixed(2)})`;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }

      // Subtle analog film grain flecks (32 sparse rects per frame, low cost)
      ctx.fillStyle = 'rgba(210, 204, 190, 0.045)';
      for (let g = 0; g < 28; g += 1) {
        const gx = Math.floor(Math.random() * WIDTH);
        const gy = Math.floor(Math.random() * HEIGHT);
        ctx.fillRect(gx, gy, 2, 1);
      }

      // CRT scanlines + left shadow pass
      ctx.drawImage(overlayLayer, 0, 0);

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={WIDTH}
      height={HEIGHT}
      className="title-backdrop-canvas"
      aria-hidden="true"
    />
  );
}
