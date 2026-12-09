import { memo } from "react";

/** Deterministic pseudo-random so the scene looks the same on every render. */
function rnd(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

const PETALS = Array.from({ length: 16 }, (_, i) => ({
  left: Math.round(rnd(i + 1) * 100),
  size: 8 + Math.round(rnd(i + 20) * 9),
  delay: -Math.round(rnd(i + 40) * 22),
  dur: 14 + Math.round(rnd(i + 60) * 12),
  drift: (rnd(i + 80) - 0.5) * 140,
  hue: i % 3,
}));

function Flower({ x, y, s = 1, color, delay = 0 }: { x: number; y: number; s?: number; color: string; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway" style={{ animationDelay: `${delay}s` }}>
        <use href="#flower" color={color} />
      </g>
    </g>
  );
}

function Tree({ x, y, s = 1, kind = "round", delay = 0 }: { x: number; y: number; s?: number; kind?: "round" | "fruit" | "cypress" | "palm"; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway slow" style={{ animationDelay: `${delay}s` }}>
        <use href={`#tree-${kind}`} />
      </g>
    </g>
  );
}

function Butterfly({ className, color }: { className: string; color: string }) {
  return (
    <div className={`butterfly ${className}`} aria-hidden="true">
      <svg viewBox="0 0 40 30" width="100%" height="100%">
        <g className="wings" style={{ color }}>
          <path d="M20 15 C10 0 0 4 3 14 C5 21 14 20 20 15Z" fill="currentColor" opacity=".92" />
          <path d="M20 15 C30 0 40 4 37 14 C35 21 26 20 20 15Z" fill="currentColor" opacity=".92" />
          <path d="M20 15 C12 22 8 30 14 29 C18 28 20 22 20 15Z" fill="currentColor" opacity=".7" />
          <path d="M20 15 C28 22 32 30 26 29 C22 28 20 22 20 15Z" fill="currentColor" opacity=".7" />
        </g>
        <rect x="19" y="8" width="2" height="16" rx="1" fill="#14503a" />
      </svg>
    </div>
  );
}

function Bird({ className }: { className: string }) {
  return (
    <div className={`bird ${className}`} aria-hidden="true">
      <svg viewBox="0 0 40 20" width="100%" height="100%">
        <path className="flap" d="M2 12 C10 0 18 2 20 10 C22 2 30 0 38 12 C30 8 24 10 20 14 C16 10 10 8 2 12Z" fill="#1e7f58" />
      </svg>
    </div>
  );
}

function Lantern({ left, len, delay, color }: { left: string; len: number; delay: number; color: string }) {
  return (
    <div className="lantern" style={{ left, animationDelay: `${delay}s` }} aria-hidden="true">
      <svg viewBox="0 0 40 120" width="100%" height="100%" style={{ height: len }}>
        <line x1="20" y1="0" x2="20" y2={len - 52} stroke="#b08a3a" strokeWidth="1.5" />
        <g transform={`translate(0 ${len - 52})`}>
          <path d="M20 0 L26 6 H14Z" fill="#b08a3a" />
          <path d="M14 6 H26 L31 24 L26 44 H14 L9 24Z" fill={color} className="glow" />
          <path d="M14 6 L20 24 L14 44 M26 6 L20 24 L26 44 M9 24 H31" stroke="#8a6a22" strokeWidth="1" fill="none" opacity=".6" />
          <path d="M13 44 H27 L24 50 H16Z" fill="#b08a3a" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Decorative "garden of paradise" scene behind every screen: layered hills, a river, fruit trees, palms,
 * flowers, lanterns, birds, butterflies and drifting petals. Pure SVG/CSS, transform + opacity only.
 */
function GardenBase({ dim = false }: { dim?: boolean }) {
  return (
    <div className={`garden ${dim ? "dim" : ""}`} aria-hidden="true">
      <div className="sun-glow" />
      <div className="cloud c1" />
      <div className="cloud c2" />
      <div className="cloud c3" />

      <Lantern left="4%" len={92} delay={0} color="#f6d27a" />
      <Lantern left="10%" len={60} delay={-1.6} color="#7fd2a8" />
      <Lantern left="88%" len={74} delay={-0.8} color="#f6d27a" />
      <Lantern left="94%" len={100} delay={-2.4} color="#7fd2a8" />

      <Bird className="b1" />
      <Bird className="b2" />
      <Bird className="b3" />
      <Butterfly className="f1" color="#f28fb8" />
      <Butterfly className="f2" color="#f6b84f" />
      <Butterfly className="f3" color="#8ec8f2" />
      <Butterfly className="f4" color="#c79bf0" />

      {PETALS.map((p, i) => (
        <span
          key={i}
          className={`petal h${p.hue}`}
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size * 0.7,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.dur}s`,
            ["--drift" as string]: `${p.drift}px`,
          }}
        />
      ))}

      <svg className="scene" viewBox="0 0 1600 520" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="gRiver" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#a9e4ee" />
            <stop offset=".5" stopColor="#6fcfdc" />
            <stop offset="1" stopColor="#a9e4ee" />
          </linearGradient>
          <linearGradient id="gHillFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#cdebd8" />
            <stop offset="1" stopColor="#bfe3cd" />
          </linearGradient>
          <linearGradient id="gHillMid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9fd9b6" />
            <stop offset="1" stopColor="#7cc99b" />
          </linearGradient>
          <linearGradient id="gHillNear" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#57b883" />
            <stop offset="1" stopColor="#2f9763" />
          </linearGradient>

          <g id="flower">
            <line x1="0" y1="0" x2="0" y2="46" stroke="#2f8f5c" strokeWidth="3" strokeLinecap="round" />
            <path d="M0 30 C10 24 16 26 18 20 C10 20 4 24 0 30Z" fill="#3fae72" />
            <g transform="translate(0 0)">
              <circle cx="0" cy="-9" r="7" fill="currentColor" />
              <circle cx="8.5" cy="-3" r="7" fill="currentColor" />
              <circle cx="5.3" cy="7" r="7" fill="currentColor" />
              <circle cx="-5.3" cy="7" r="7" fill="currentColor" />
              <circle cx="-8.5" cy="-3" r="7" fill="currentColor" />
              <circle cx="0" cy="0" r="5" fill="#ffe27a" />
            </g>
          </g>

          <g id="tree-round">
            <rect x="-7" y="-80" width="14" height="80" rx="5" fill="#8a5a3c" />
            <circle cx="0" cy="-118" r="46" fill="#2f9e63" />
            <circle cx="-38" cy="-92" r="34" fill="#2a9059" />
            <circle cx="38" cy="-92" r="34" fill="#35a76b" />
            <circle cx="-10" cy="-135" r="28" fill="#4cbf80" opacity=".85" />
            <circle cx="22" cy="-112" r="18" fill="#58c98b" opacity=".6" />
          </g>
          <g id="tree-fruit">
            <rect x="-7" y="-76" width="14" height="76" rx="5" fill="#7d5236" />
            <circle cx="0" cy="-114" r="44" fill="#2b9a5f" />
            <circle cx="-36" cy="-90" r="32" fill="#27895a" />
            <circle cx="36" cy="-90" r="32" fill="#32a468" />
            <circle cx="-8" cy="-130" r="26" fill="#47b97a" opacity=".85" />
            <circle cx="-22" cy="-100" r="6" fill="#e8504a" />
            <circle cx="14" cy="-126" r="6" fill="#f28a3b" />
            <circle cx="30" cy="-96" r="6" fill="#e8504a" />
            <circle cx="-4" cy="-84" r="6" fill="#f2c13b" />
            <circle cx="-44" cy="-80" r="5" fill="#f28a3b" />
          </g>
          <g id="tree-cypress">
            <rect x="-4" y="-18" width="8" height="18" rx="3" fill="#7d5236" />
            <path d="M0 -18 C-26 -50 -24 -140 0 -210 C24 -140 26 -50 0 -18Z" fill="#1f7a52" />
            <path d="M0 -30 C-12 -60 -10 -130 0 -190 C10 -130 12 -60 0 -30Z" fill="#2e9462" opacity=".7" />
          </g>
          <g id="tree-palm">
            <path d="M0 0 C8 -50 -6 -100 6 -160" stroke="#9b6b45" strokeWidth="11" fill="none" strokeLinecap="round" />
            <path d="M0 -20 H12 M-2 -50 H11 M0 -80 H10 M2 -110 H12 M3 -135 H13" stroke="#7d5236" strokeWidth="2.5" opacity=".5" />
            <g transform="translate(6 -160)" fill="none" stroke="#2e9a5f" strokeWidth="8" strokeLinecap="round">
              <path d="M0 0 C-30 -26 -66 -22 -92 0" />
              <path d="M0 0 C30 -26 66 -22 92 0" />
              <path d="M0 0 C-22 -44 -52 -58 -78 -52" />
              <path d="M0 0 C22 -44 52 -58 78 -52" />
              <path d="M0 0 C-6 -46 -4 -74 -14 -92" />
              <path d="M0 0 C6 -46 4 -74 14 -92" />
            </g>
            <circle cx="2" cy="-156" r="6" fill="#c9852f" />
            <circle cx="12" cy="-152" r="6" fill="#b8741f" />
          </g>
        </defs>

        <path d="M0 300 C200 230 380 270 560 250 S900 200 1100 250 S1450 270 1600 230 L1600 520 L0 520Z" fill="url(#gHillFar)" />
        <Tree x={170} y={300} s={0.5} kind="cypress" />
        <Tree x={250} y={296} s={0.42} kind="round" />
        <Tree x={1330} y={286} s={0.46} kind="round" />
        <Tree x={1420} y={292} s={0.5} kind="cypress" />
        <path d="M0 350 C250 290 420 340 640 320 S1000 280 1250 330 S1500 340 1600 310 L1600 520 L0 520Z" fill="url(#gHillMid)" />
        <Tree x={90} y={356} s={0.8} kind="palm" delay={-1} />
        <Tree x={1500} y={330} s={0.85} kind="palm" delay={-2} />
        <Tree x={380} y={346} s={0.62} kind="fruit" delay={-.5} />
        <Tree x={1180} y={326} s={0.6} kind="fruit" delay={-1.5} />

        <path d="M-20 405 C300 365 500 435 800 400 S1300 355 1620 400 L1620 445 C1300 405 1100 460 800 445 S300 480 -20 450Z" fill="url(#gRiver)" />
        <g fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".75">
          <path className="ripple r1" d="M60 418 C140 410 200 426 270 418" />
          <path className="ripple r2" d="M520 430 C610 420 680 438 770 428" />
          <path className="ripple r3" d="M980 420 C1070 410 1150 426 1230 416" />
          <path className="ripple r4" d="M1330 400 C1400 392 1460 404 1540 396" />
        </g>

        <path d="M0 440 C300 410 600 460 900 435 S1400 415 1600 440 L1600 520 L0 520Z" fill="url(#gHillNear)" />
        <Tree x={210} y={462} s={1.05} kind="fruit" delay={-0.2} />
        <Tree x={1390} y={452} s={1.1} kind="round" delay={-1.2} />
        <Tree x={640} y={462} s={0.5} kind="cypress" />
        <Tree x={1010} y={458} s={0.46} kind="cypress" />
        <Tree x={800} y={470} s={0.66} kind="palm" delay={-0.8} />

        <path d="M0 492 C400 470 800 506 1200 484 S1500 484 1600 492 L1600 520 L0 520Z" fill="#2a8f5c" />
        <Flower x={40} y={452} s={0.8} color="#f28fb8" delay={0} />
        <Flower x={96} y={466} s={0.9} color="#ffffff" delay={-1} />
        <Flower x={150} y={448} s={0.7} color="#f6a04f" delay={-2} />
        <Flower x={330} y={470} s={0.85} color="#ffd24d" delay={-0.5} />
        <Flower x={386} y={458} s={0.7} color="#f28fb8" delay={-1.5} />
        <Flower x={470} y={474} s={0.9} color="#ffffff" delay={-2.2} />
        <Flower x={560} y={468} s={0.75} color="#c79bf0" delay={-0.3} />
        <Flower x={720} y={478} s={0.85} color="#f28fb8" delay={-1.1} />
        <Flower x={900} y={476} s={0.8} color="#ffd24d" delay={-1.9} />
        <Flower x={1090} y={470} s={0.9} color="#ffffff" delay={-0.7} />
        <Flower x={1170} y={462} s={0.7} color="#f6a04f" delay={-2.4} />
        <Flower x={1260} y={474} s={0.85} color="#f28fb8" delay={-1.3} />
        <Flower x={1330} y={468} s={0.75} color="#c79bf0" delay={-0.1} />
        <Flower x={1480} y={462} s={0.9} color="#ffd24d" delay={-1.7} />
        <Flower x={1550} y={450} s={0.8} color="#ffffff" delay={-2.8} />
      </svg>
    </div>
  );
}

export const Garden = memo(GardenBase);
