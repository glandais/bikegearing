import { TWO_PI } from "../constants.js";
import { BikeGearingPoint } from "../math.js";

/**
 * Toothed element of the belt path.
 * sigma = +1 : chain wraps the element convexly, angle decreases with u
 * sigma = -1 : chain wraps the element concavely, angle increases with u
 */
export interface Element {
  c: BikeGearingPoint;
  /** pitch radius */
  R: number;
  /** angle between two seats */
  da: number;
  sigma: 1 | -1;
}

export type ArcName = "cog" | "guide" | "tension" | "ring";

export interface LineSeg {
  kind: "line";
  p0: BikeGearingPoint;
  p1: BikeGearingPoint;
  len: number;
}

export interface ArcSeg {
  kind: "arc";
  name: ArcName;
  el: Element;
  thIn: number;
  sweep: number;
  /** polygon length: (sweep / da) * pitch */
  len: number;
}

export interface PolySeg {
  kind: "poly";
  pts: BikeGearingPoint[];
  /** cumulated length at each point */
  cum: number[];
  len: number;
}

export type Segment = LineSeg | ArcSeg | PolySeg;

export const MAX_SWEEP = 1.9 * Math.PI;

export function mod(x: number, m: number): number {
  const r = x % m;
  return r < 0 ? r + m : r;
}

export function mod2PI(a: number): number {
  return mod(a, TWO_PI);
}

/** x wrapped into [-m/2, m/2] */
export function wrapHalf(x: number, m: number): number {
  return x - m * Math.round(x / m);
}

/**
 * Belt tangent travelling from A to B (signed radii rho = sigma * R).
 * Writes PA (out[o], out[o+1]) and PB (out[o+2], out[o+3]).
 * Returns false when no tangent exists. No allocation.
 */
export function beltTangentInto(
  ax: number,
  ay: number,
  rhoA: number,
  bx: number,
  by: number,
  rhoB: number,
  out: Float64Array,
  o: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const D = Math.hypot(dx, dy);
  if (D <= Math.abs(rhoA - rhoB) + 1e-6) {
    return false;
  }
  const a = Math.atan2(dy, dx) + Math.acos((rhoA - rhoB) / D);
  const nx = Math.cos(a);
  const ny = Math.sin(a);
  out[o] = ax + rhoA * nx;
  out[o + 1] = ay + rhoA * ny;
  out[o + 2] = bx + rhoB * nx;
  out[o + 3] = by + rhoB * ny;
  return true;
}

const tangentScratch = new Float64Array(4);

export function beltTangent(
  A: Element,
  B: Element
): [BikeGearingPoint, BikeGearingPoint] | null {
  const ok = beltTangentInto(
    A.c.x,
    A.c.y,
    A.sigma * A.R,
    B.c.x,
    B.c.y,
    B.sigma * B.R,
    tangentScratch,
    0
  );
  if (!ok) {
    return null;
  }
  return [
    new BikeGearingPoint(tangentScratch[0], tangentScratch[1]),
    new BikeGearingPoint(tangentScratch[2], tangentScratch[3]),
  ];
}

/** Sweep of an arc from angle thIn to angle thOut, following sigma */
export function arcSweep(thIn: number, thOut: number, sigma: 1 | -1): number {
  return sigma === 1 ? mod2PI(thIn - thOut) : mod2PI(thOut - thIn);
}

export function lineSeg(p0: BikeGearingPoint, p1: BikeGearingPoint): LineSeg {
  return { kind: "line", p0, p1, len: p0.dist(p1) };
}

export function arcSeg(
  name: ArcName,
  el: Element,
  entry: BikeGearingPoint,
  exit: BikeGearingPoint,
  pitch: number
): ArcSeg {
  const thIn = Math.atan2(entry.y - el.c.y, entry.x - el.c.x);
  const thOut = Math.atan2(exit.y - el.c.y, exit.x - el.c.x);
  const sweep = arcSweep(thIn, thOut, el.sigma);
  return { kind: "arc", name, el, thIn, sweep, len: (sweep / el.da) * pitch };
}

export function polySeg(pts: BikeGearingPoint[]): PolySeg {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + pts[i - 1].dist(pts[i]));
  }
  return { kind: "poly", pts, cum, len: cum[cum.length - 1] };
}

/**
 * Closed chain path: S0, cogArc, S1, guideArc, S2, tensionArc, S3, ringArc.
 * u = 0 is the ring exit (top), u increases toward the cog.
 */
export class ChainPath {
  segs: Segment[];
  starts: number[] = [];
  length: number = 0;
  pitch: number;

  constructor(segs: Segment[], pitch: number) {
    this.segs = segs;
    this.pitch = pitch;
    for (const seg of segs) {
      this.starts.push(this.length);
      this.length += seg.len;
    }
  }

  pointAt(u: number): BikeGearingPoint {
    const segs = this.segs;
    let i = segs.length - 1;
    for (let k = 1; k < segs.length; k++) {
      if (u < this.starts[k]) {
        i = k - 1;
        break;
      }
    }
    const seg = segs[i];
    const ul = Math.max(0, Math.min(seg.len, u - this.starts[i]));
    if (seg.kind === "line") {
      const r = seg.len > 0 ? ul / seg.len : 0;
      return seg.p0.ratio(seg.p1, r);
    } else if (seg.kind === "arc") {
      const el = seg.el;
      const th = seg.thIn - el.sigma * (ul / this.pitch) * el.da;
      return new BikeGearingPoint(
        el.c.x + el.R * Math.cos(th),
        el.c.y + el.R * Math.sin(th)
      );
    } else {
      const cum = seg.cum;
      let lo = 0;
      let hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= ul) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const d = cum[hi] - cum[lo];
      const r = d > 0 ? (ul - cum[lo]) / d : 0;
      return seg.pts[lo].ratio(seg.pts[hi], r);
    }
  }

  arcIndex(name: ArcName): number {
    return this.segs.findIndex((s) => s.kind === "arc" && s.name === name);
  }

  arc(name: ArcName): ArcSeg | null {
    const i = this.arcIndex(name);
    const seg = i >= 0 ? this.segs[i] : null;
    return seg && seg.kind === "arc" ? seg : null;
  }

  arcRange(name: ArcName): [number, number] {
    const i = this.arcIndex(name);
    if (i < 0) {
      return [0, 0];
    }
    return [this.starts[i], this.starts[i] + this.segs[i].len];
  }
}
