import { useEffect, useRef } from 'react';

// Falling petals on a 2D canvas behind the UI. Cursor parallax shifts them;
// the hero arrow dispatches "panda:gust" to push them outward.
const PALETTE: [string, string][] = [
  ['#c93a7c', '#ffc2de'], ['#d8466e', '#ffd0d9'], ['#7c4ad0', '#e0cbff'],
  ['#e2804a', '#ffdcb4'], ['#b0378f', '#ffb3e0'],
];

interface Petal {
  x: number; y: number; z: number; size: number; speed: number;
  swayAmp: number; swayFreq: number; swayPhase: number; spin: number; angle: number;
  flip: number; flipSpeed: number; color: number;
}

function makeSprite(deep: string, light: string, blur: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const pad = 20;
  c.width = c.height = 64 + pad * 2;
  const g = c.getContext('2d')!;
  const s = 32;
  g.filter = blur ? `blur(${blur}px)` : 'none';
  g.translate(pad + 32, pad + 32);
  g.beginPath();
  g.moveTo(0, -s);
  g.bezierCurveTo(s * 0.6, -s * 0.5, s * 0.55, s * 0.6, 0, s * 0.85);
  g.bezierCurveTo(-s * 0.55, s * 0.6, -s * 0.6, -s * 0.5, 0, -s);
  const grad = g.createLinearGradient(0, -s, 0, s);
  grad.addColorStop(0, light);
  grad.addColorStop(1, deep);
  g.fillStyle = grad;
  g.fill();
  return c;
}

export function Petals() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sprites = PALETTE.map(([d, l]) => [0, 1.5, 4, 8].map((b) => makeSprite(d, l, b)));
    const pointer = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5 };
    let gust = 0;
    let gustTarget = 0;
    let alpha = 0;
    let petals: Petal[] = [];
    let w = 0, h = 0, dpr = 1;
    let raf = 0;
    let last = performance.now();

    const count = () => Math.round(Math.min(80, Math.max(30, (w * h) / 18000)));
    const spawn = (above: boolean): Petal => {
      const z = Math.random();
      return {
        x: Math.random() * w,
        y: above ? -60 - Math.random() * 270 : Math.random() * h,
        z,
        size: 9 + z * z * 44,
        speed: 18 + z * 46 + Math.random() * 10,
        swayAmp: 14 + Math.random() * 30,
        swayFreq: 0.5 + Math.random() * 0.9,
        swayPhase: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 1.6,
        angle: Math.random() * Math.PI * 2,
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 1.2 + Math.random() * 2.2,
        color: Math.floor(Math.random() * PALETTE.length),
      };
    };

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      petals = Array.from({ length: count() }, () => spawn(false));
    };

    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX / w;
      pointer.y = e.clientY / h;
    };
    const onGust = (e: Event) => { gustTarget = (e as CustomEvent<boolean>).detail ? 1 : 0; };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 3);
      pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 3);
      gust += (gustTarget - gust) * Math.min(1, dt * 2.5);
      const target = document.body.classList.contains('ready') ? 1 : 0;
      alpha += (target - alpha) * Math.min(1, dt * 1.2);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      for (const p of petals) {
        p.y += p.speed * (1 + gust * 0.6) * dt * (reduce ? 0.3 : 1);
        p.swayPhase += p.swayFreq * dt;
        p.angle += p.spin * dt;
        p.flip += p.flipSpeed * dt;
        const depth = 0.2 + p.z;
        const sway = Math.sin(p.swayPhase) * p.swayAmp;
        const parX = -(pointer.sx - 0.5) * 60 * depth;
        const parY = -(pointer.sy - 0.5) * 34 * depth;
        p.x += gust * 260 * depth * Math.sign(p.x - w / 2 || 1) * dt * 0.5;
        const x = p.x + sway + parX;
        const y = p.y + parY;
        const scaleX = 0.25 + 0.75 * Math.abs(Math.cos(p.flip));
        const opacity = (0.6 + p.z * 0.4) * (0.55 + 0.45 * Math.abs(Math.cos(p.flip)));
        const blurIdx = p.z > 0.88 ? 3 : p.z > 0.72 ? 2 : p.z < 0.12 ? 1 : 0;
        const img = sprites[p.color][blurIdx];
        const drawSize = p.size * 2.2;
        ctx.save();
        ctx.globalAlpha = alpha * opacity;
        ctx.translate(x, y);
        ctx.rotate(p.angle);
        ctx.scale(scaleX, 1);
        ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        ctx.restore();

        if (y > h + 60 || x < -120 || x > w + 120) Object.assign(p, spawn(true), { x: Math.random() * w });
      }
      raf = requestAnimationFrame(frame);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('panda:gust', onGust);
    raf = requestAnimationFrame((t) => { last = t; frame(t); });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('panda:gust', onGust);
    };
  }, []);

  return <canvas ref={canvasRef} className="petals" aria-hidden="true" />;
}
