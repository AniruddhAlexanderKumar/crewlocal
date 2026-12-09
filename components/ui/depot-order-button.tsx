'use client';

import { useTranslator } from "../../app/client-language";

/**
 * Depot — Animated Order Button with a Delivery Van, a free piece by Code and Chill.
 * Full version: the checkout card, delivery note and one-line re-skin: https://codeandchill.store/components/depot?utm_source=21st&utm_medium=code
 */
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import "./depot-order-button.css";

type DepotPhase = "idle" | "running" | "done";

export interface DepotOrderButtonProps {
  label: string;
  pending: boolean;
  saved: boolean;
  onAnimationEnd: () => void;
}

/* ---- the places, in viewBox units -------------------------------------- */
const OFF_LEFT = -130; // fully clear of the pill's left edge
const PARKED = 50; // side shutter lands on the parcel
const OFF_RIGHT = 350; // fully clear of the pill's right edge
const BAY_X = PARKED + 46; // 96, the middle of the open shutter
const ROAD_X = 89; // between the axles, clear of the rear wheel
const ROAD_Y = 36.5; // parcel centre on the road
const FLOOR_Y = 24.5; // parcel centre on the bay floor
const PARCEL_START_Y = -12; // above the pill's clip, so it drops INTO frame
const WHEEL_DEG = 7.639;
/* van__pitch pivots on the bottom-centre of its own box */
const PITCH_OX = 77.5;
const PITCH_OY = 34.5;
const SHUTTER_TOP = 8;
const BAY_H = 24;

/* ---- easing ------------------------------------------------------------ */
type Ease = (t: number) => number;

/* CSS cubic-bezier(), solved for x then sampled for y. */
function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-5) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 24; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const LINEAR: Ease = (t) => t;
const EASE_OUT = bezier(0, 0, 0.58, 1);
/* A brake never overshoots: a van that rolls backwards for two frames on
   arrival is the one thing the eye catches. Arrival is a pure decelerate. */
const BRAKE = bezier(0.24, 0.62, 0.3, 1);
const LAUNCH = bezier(0.5, 0, 0.74, 0.52);
/* The settle back to level. Calm, critically damped, no overshoot. */
const SETTLE = bezier(0.22, 1, 0.36, 1);
const DROP = bezier(0.42, 0, 0.72, 1);
const SHUTTER_UP = bezier(0.3, 0.85, 0.35, 1);
const SHUTTER_DOWN = bezier(0.45, 0, 0.4, 1);
const HOP_RISE = bezier(0.2, 0.72, 0.4, 1);
const HOP_FALL = bezier(0.5, 0, 0.85, 0.6);

/* One animatable number. It captures `from` when `to()` is called. */
class Channel {
  v: number; a: number; b: number; t = 1; d = 0; e: Ease = LINEAR;
  constructor(v: number) { this.v = this.a = this.b = v; }
  to(b: number, d: number, e: Ease) {
    this.a = this.v; this.b = b; this.d = d; this.e = e; this.t = d > 0 ? 0 : 1;
    if (this.t === 1) this.v = b;
  }
  set(v: number) { this.v = this.a = this.b = v; this.t = 1; }
  tick(dt: number) {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / this.d);
    this.v = this.a + (this.b - this.a) * this.e(this.t);
    return true;
  }
}

const reducedQuery = () =>
  typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

const BODY = "M4 34 L4 9 Q4 4 9 4 L80 4 L80 12 L97 12 L107 22 L112 22 Q117 22 117 28 L117 34 Z";
const TICK_XS = [6, 46, 86, 126, 166, 206, 246, 286];

function Wheel({ x, wheelRef }: { x: number; wheelRef: RefObject<SVGGElement | null> }) {
  return (
    <g transform={`translate(${x} 36.5)`}>
      <g ref={wheelRef}>
        <circle className="dp-tyre" r="7.5" />
        <circle className="dp-rim" r="4.2" />
        <path className="dp-spokes" d="M0 -4.2 L0 4.2 M-3.64 -2.1 L3.64 2.1 M-3.64 2.1 L3.64 -2.1" />
        <circle className="dp-tyre" r="1.5" />
      </g>
    </g>
  );
}

export default function DepotOrderButton({
  label,
  pending,
  saved,
  onAnimationEnd,
}: DepotOrderButtonProps) {
  const t = useTranslator();
  const [phase, setPhase] = useState<DepotPhase>("idle");

  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (s: string) => `dp${uid}-${s}`;

  const vanRef = useRef<SVGGElement>(null);
  const liftRef = useRef<SVGGElement>(null);
  const pitchRef = useRef<SVGGElement>(null);
  const curtainRef = useRef<SVGRectElement>(null);
  const railRef = useRef<SVGRectElement>(null);
  const wheelARef = useRef<SVGGElement>(null);
  const wheelBRef = useRef<SVGGElement>(null);
  const parcelRef = useRef<SVGGElement>(null);
  const cutRef = useRef<SVGRectElement>(null);

  const onEnd = useRef(onAnimationEnd);
  useEffect(() => { onEnd.current = onAnimationEnd; }, [onAnimationEnd]);

  useEffect(() => {
    if (!saved) return;
    const vx = new Channel(OFF_LEFT);
    const shutter = new Channel(1);
    const pitch = new Channel(0);
    const bob = new Channel(0);
    const px = new Channel(ROAD_X);
    const py = new Channel(PARCEL_START_Y);
    const all = [vx, shutter, pitch, bob, px, py];

    let state: DepotPhase = "idle";
    let aboard = false;
    let raf = 0, last = 0, alive = true;
    let timers: number[] = [];

    const draw = () => {
      const x = vx.v;
      vanRef.current?.setAttribute("transform", `translate(${x.toFixed(2)} 3.5)`);
      const spin = `rotate(${(x * WHEEL_DEG).toFixed(2)})`;
      wheelARef.current?.setAttribute("transform", spin);
      wheelBRef.current?.setAttribute("transform", spin);
      liftRef.current?.setAttribute("transform", `translate(0 ${bob.v.toFixed(3)})`);
      pitchRef.current?.setAttribute("transform", `rotate(${pitch.v.toFixed(3)} ${PITCH_OX} ${PITCH_OY})`);
      const s = shutter.v;
      curtainRef.current?.setAttribute(
        "transform",
        `translate(0 ${SHUTTER_TOP}) scale(1 ${s.toFixed(4)}) translate(0 ${-SHUTTER_TOP})`,
      );
      railRef.current?.setAttribute("transform", `translate(0 ${((s - 1) * BAY_H).toFixed(3)})`);
      parcelRef.current?.setAttribute("transform", `translate(${(px.v - x).toFixed(2)} ${py.v.toFixed(2)})`);
      /* hidden = (bay top 8 + 24 × shutter) − (parcel top 17). At shutter 1
         that is 15, the parcel's full height, so it is gone the instant the
         shutter is shut and never has to be switched off. */
      const hidden = aboard ? Math.max(0, s * BAY_H - 9) : -40;
      cutRef.current?.setAttribute("y", (-7.5 + hidden).toFixed(3));
    };

    const loop = (t: number) => {
      const dt = last ? Math.min(64, t - last) : 16.7;
      last = t;
      let moving = false;
      for (const c of all) moving = c.tick(dt) || moving;
      draw();
      if (moving) raf = requestAnimationFrame(loop);
      else { raf = 0; last = 0; }
    };
    const kick = () => {
      if (!raf && alive) { last = 0; raf = requestAnimationFrame(loop); }
    };

    const van = (add: string[], remove: string[] = []) => {
      const el = vanRef.current;
      if (!el) return;
      el.classList.remove(...remove);
      el.classList.add(...add);
    };

    const go = (next: DepotPhase) => { state = next; setPhase(next); };
    const clear = () => { timers.forEach(clearTimeout); timers = []; };

    /* Everything back to its mark, with no motion. */
    const reset = () => {
      van([], ["is-driving", "is-braking", "is-launching"]);
      aboard = false;
      vx.set(OFF_LEFT); shutter.set(1); pitch.set(0); bob.set(0);
      px.set(ROAD_X); py.set(PARCEL_START_Y);
      draw();
    };

    /* ---- the score: absolute ms from the press, so a late beat cannot
       push the ones after it out of step ----------------------------------- */
    const SCORE: [number, () => void][] = [
      /* the parcel is set down on the road */
      [80, () => py.to(ROAD_Y, 300, DROP)],

      /* the van arrives, and brakes */
      [260, () => { van(["is-driving"]); vx.to(PARKED, 880, BRAKE); }],
      [940, () => van(["is-braking"])],
      [1140, () => pitch.to(1.8, 150, EASE_OUT)], // nose dips
      [1300, () => { van([], ["is-driving", "is-braking"]); pitch.to(0, 360, SETTLE); }],

      /* the shutter goes up */
      [1380, () => shutter.to(0, 300, SHUTTER_UP)],

      /* the parcel hops aboard: rise, then fall onto the bay floor */
      [1810, () => { px.to(93, 210, LINEAR); py.to(17.5, 210, HOP_RISE); }],
      [2020, () => { px.to(BAY_X, 160, LINEAR); py.to(FLOOR_Y, 160, HOP_FALL); }],
      [2180, () => { aboard = true; bob.to(1.5, 90, EASE_OUT); }], // the springs take the weight
      [2270, () => bob.to(0, 320, SETTLE)],

      /* the shutter comes down over it */
      [2420, () => shutter.to(1, 280, SHUTTER_DOWN)],

      /* squat on the back axle, and go */
      [2760, () => pitch.to(-2, 160, EASE_OUT)],
      [2920, () => {
        van(["is-driving", "is-launching"]);
        vx.to(OFF_RIGHT, 760, LAUNCH);
        pitch.to(0.5, 340, SETTLE);
      }],
      [3260, () => pitch.to(0, 300, EASE_OUT)],

      /* and the pill closes behind it */
      [3700, () => {
        van([], ["is-driving", "is-launching"]);
        go("done");
        timers.push(window.setTimeout(() => onEnd.current(), 350));
      }],
    ];

    const runStill = () => {
      clear();
      reset();
      go("done");
      onEnd.current();
    };

    const run = () => {
      reset();
      go("running");
      timers = SCORE.map(([at, beat]) =>
        window.setTimeout(() => { if (alive) { beat(); kick(); } }, at),
      );
    };

    /* Someone who turns motion off mid-run gets the outcome, not a frozen van. */
    const mq = reducedQuery();
    const onMotion = (e: MediaQueryListEvent) => { if (e.matches && state === "running") runStill(); };
    mq?.addEventListener("change", onMotion);

    if (mq?.matches) runStill();
    else run();

    return () => {
      alive = false;
      clear();
      cancelAnimationFrame(raf);
      mq?.removeEventListener("change", onMotion);
    };
  }, [saved]);

  return (
    <div className="dp-root" data-phase={phase}>
      <button
        type="submit"
        className="dp-cta"
        aria-label={saved ? t("Job saved") : undefined}
        disabled={pending || saved}
      >
        {/* The street lives inside the pill's own clip, so the van enters and
            leaves through its rounded ends. One viewBox unit is one CSS pixel
            at the design height; `slice` lets the road run off both sides. */}
        <span className="dp-scene" aria-hidden="true">
          <svg viewBox="0 0 332 62" preserveAspectRatio="xMidYMid slice" focusable="false">
            <defs>
              <clipPath id={id("body")} clipPathUnits="userSpaceOnUse">
                <path d={BODY} />
              </clipPath>
              {/* slats in a pattern, so scaling the curtain compresses them */}
              <pattern id={id("slats")} width="4" height="3.4" patternUnits="userSpaceOnUse">
                <rect className="dp-slat" width="4" height="3.4" />
                <rect className="dp-slat-line" width="4" height="1.1" y="2.3" />
              </pattern>
              <linearGradient id={id("beam")} x1="0" y1="0" x2="1" y2="0">
                <stop className="dp-beam-near" offset="0" />
                <stop className="dp-beam-far" offset="1" />
              </linearGradient>
              <radialGradient id={id("pool")} cx=".5" cy="1" r=".72">
                <stop className="dp-pool-near" offset="0" />
                <stop className="dp-pool-far" offset="1" />
              </radialGradient>
              {/* the parcel's cut, in its own coordinates; moved by the shutter */}
              <clipPath id={id("cut")} clipPathUnits="userSpaceOnUse">
                <rect ref={cutRef} x="-20" y="-47.5" width="40" height="60" />
              </clipPath>
            </defs>

            {/* the road */}
            <g>
              <ellipse cx="128" cy="47.5" rx="86" ry="15" fill={`url(#${id("pool")})`} />
              <line className="dp-road-edge" x1="-20" y1="47.5" x2="352" y2="47.5" />
              <g className="dp-road-ticks">
                {TICK_XS.map((x) => (
                  <line key={x} x1={x} y1="53" x2={x + 18} y2="53" />
                ))}
              </g>
            </g>

            {/* the van: everything below reads its one travel number */}
            <g ref={vanRef} className="dp-van" transform={`translate(${OFF_LEFT} 3.5)`}>
              <g className="dp-speed">
                <line x1="-24" y1="12" x2="-6" y2="12" />
                <line x1="-30" y1="21" x2="-8" y2="21" />
                <line x1="-22" y1="30" x2="-5" y2="30" />
              </g>
              <g className="dp-dust">
                <circle cx="10" cy="41" r="3.4" />
                <circle cx="1" cy="38" r="2.6" />
                <circle cx="-6" cy="42" r="2" />
              </g>

              {/* body: bobs on its springs (lift) and tips on its nose (pitch) */}
              <g ref={liftRef}>
                <g ref={pitchRef}>
                  <path className="dp-shell" d={BODY} />
                  <g clipPath={`url(#${id("body")})`}>
                    <rect className="dp-stripe" x="0" y="26.5" width="122" height="4" />
                    <rect className="dp-shade" x="0" y="30.5" width="122" height="4" />
                    <rect className="dp-roof" x="0" y="4" width="82" height="2.6" />
                  </g>

                  {/* the cargo bay, and the roller shutter that closes it */}
                  <rect className="dp-bay" x="30" y="8" width="32" height="24" rx="1.2" />
                  <rect className="dp-bay-floor" x="30" y="30.6" width="32" height="1.4" />
                  <rect ref={curtainRef} x="30" y="8" width="32" height="24" fill={`url(#${id("slats")})`} />
                  <rect ref={railRef} className="dp-rail" x="29.4" y="30" width="33.2" height="2.2" rx="1.1" />
                  <rect className="dp-bay-frame" x="29.4" y="7.4" width="33.2" height="25.2" rx="1.6" />

                  {/* cab: a door window and a raked windscreen either side of the A-pillar */}
                  <path className="dp-glass" d="M82.5 14 L89.4 14 L89.4 21 L82.5 21 Z" />
                  <path className="dp-glass" d="M91 14 L96 14 L103.6 21 L91 21 Z" />
                  <line className="dp-seam" x1="80.8" y1="12.4" x2="80.8" y2="33" />
                  <line className="dp-handle" x1="83.6" y1="24.4" x2="87.4" y2="24.4" />
                  <path className="dp-mirror" d="M96.6 12.6 L100.4 10.4" />

                  <text className="dp-mark" x="7.5" y="19.4">{"DEPOT"}</text>

                  <rect className="dp-lamp dp-lamp--tail" x="4.4" y="24" width="2.6" height="4.4" rx="1.2" />
                  <rect className="dp-lamp dp-lamp--head" x="113.6" y="23.8" width="3.4" height="3.6" rx="1.4" />
                  <path className="dp-beam" d="M116 24 L155 16 L155 34 L116 29 Z" fill={`url(#${id("beam")})`} />
                </g>
              </g>

              {/* wheels: the outer g places them, the inner g only turns */}
              <Wheel x={22} wheelRef={wheelARef} />
              <Wheel x={99} wheelRef={wheelBRef} />

              {/* The parcel is a child of the van but cancels its travel, so it
                  stands still on the road while the van drives to it. Drawn last:
                  on a side view the thing on the pavement is in front. */}
              <g ref={parcelRef} transform={`translate(${ROAD_X - OFF_LEFT} ${PARCEL_START_Y})`}>
                <g clipPath={`url(#${id("cut")})`}>
                  <rect className="dp-parcel-box" x="-7.5" y="-7.5" width="15" height="15" rx="1.4" />
                  <path className="dp-parcel-tape" d="M-7.5 -1.4 L7.5 -1.4 M1.2 -7.5 L1.2 7.5" />
                  <rect className="dp-parcel-label" x="-5.4" y="-6" width="5.2" height="3.6" rx=".8" />
                </g>
              </g>
            </g>
          </svg>
        </span>

        {/* Both labels share one grid cell: the pill is the same size in every phase. */}
        <span className="dp-labels">
          <span className="dp-label dp-label--go">{pending && !saved ? t("Saving your job…") : label}</span>
          <span className="dp-label dp-label--done">
            <svg className="dp-tick" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4.6 12.7 L9.6 17.6 L19.4 7.2" pathLength={1} />
            </svg>{t("Job saved")} </span>
        </span>
      </button>
    </div>
  );
}
