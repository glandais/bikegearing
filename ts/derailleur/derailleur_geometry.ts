import { DERAILLEUR_CONSTANTS } from "../constants.js";
import BikeGearingCatenary from "../catenary.js";
import { BikeGearingPoint } from "../math.js";
import BikeGearingState from "../state.js";
import type { CageStatus } from "../types.js";
import {
  ChainPath,
  MAX_SWEEP,
  arcSeg,
  arcSweep,
  beltTangentInto,
  lineSeg,
  polySeg,
} from "./chain_path.js";
import type { Element, Segment } from "./chain_path.js";
import { effToothAngle, pitchRadius, toothAngle } from "./gearing.js";

export interface CageSolution {
  phi: number;
  status: CageStatus;
  slackMm: number;
  path: ChainPath | null;
}

const DEG = Math.PI / 180;

/**
 * Derailleur geometry: chainring at (cs, 0), cog at O, guide pulley at a
 * constant B-gap from the active cog, tension pulley at cageLength from the
 * guide (cage pivot coaxial with the guide pulley).
 */
export default class DerailleurGeometry {
  state: BikeGearingState;

  /** centers (x, y) and signed radii of ring, cog, guide, tension */
  private cx = new Float64Array(4);
  private cy = new Float64Array(4);
  private rho = new Float64Array(4);
  private da = new Float64Array(4);
  /** tangents S0..S3 : PA.x, PA.y, PB.x, PB.y */
  private tg = new Float64Array(16);

  constructor(state: BikeGearingState) {
    this.state = state;
  }

  get phiMin(): number {
    return DERAILLEUR_CONSTANTS.PHI_MIN_DEG * DEG;
  }

  get phiMax(): number {
    return DERAILLEUR_CONSTANTS.PHI_MAX_DEG * DEG;
  }

  guideRadius(): number {
    return pitchRadius(this.state.drv.guideTeeth);
  }

  tensionRadius(): number {
    return pitchRadius(this.state.drv.tensionTeeth);
  }

  /** Guide pulley center for an active cog of pitch radius Rcog */
  guideCenter(Rcog: number): BikeGearingPoint {
    const drv = this.state.drv;
    const d =
      Rcog + this.guideRadius() + drv.bGap + 2 * DERAILLEUR_CONSTANTS.TOOTH_TIP;
    const a = drv.guideAngleDeg * DEG;
    return new BikeGearingPoint(d * Math.cos(a), d * Math.sin(a));
  }

  tensionCenter(G: BikeGearingPoint, phi: number): BikeGearingPoint {
    const l = this.state.drv.cageLength;
    return new BikeGearingPoint(G.x + l * Math.cos(phi), G.y + l * Math.sin(phi));
  }

  elements(phi: number, Rring: number, Rcog: number): Element[] {
    const drv = this.state.drv;
    const G = this.guideCenter(Rcog);
    const T = this.tensionCenter(G, phi);
    return [
      {
        c: new BikeGearingPoint(this.state.cs, 0),
        R: Rring,
        da: effToothAngle(Rring),
        sigma: 1,
      },
      { c: new BikeGearingPoint(0, 0), R: Rcog, da: effToothAngle(Rcog), sigma: 1 },
      { c: G, R: this.guideRadius(), da: toothAngle(drv.guideTeeth), sigma: -1 },
      { c: T, R: this.tensionRadius(), da: toothAngle(drv.tensionTeeth), sigma: 1 },
    ];
  }

  /** Fill the scratch arrays (centers + tangents). No allocation. */
  private layout(phi: number, Rring: number, Rcog: number): boolean {
    const drv = this.state.drv;
    const cx = this.cx;
    const cy = this.cy;
    const rho = this.rho;
    const Rg = this.guideRadius();
    const gd = Rcog + Rg + drv.bGap + 2 * DERAILLEUR_CONSTANTS.TOOTH_TIP;
    const ga = drv.guideAngleDeg * DEG;

    // ring
    cx[0] = this.state.cs;
    cy[0] = 0;
    rho[0] = Rring;
    this.da[0] = effToothAngle(Rring);
    // cog
    cx[1] = 0;
    cy[1] = 0;
    rho[1] = Rcog;
    this.da[1] = effToothAngle(Rcog);
    // guide (concave)
    cx[2] = gd * Math.cos(ga);
    cy[2] = gd * Math.sin(ga);
    rho[2] = -Rg;
    this.da[2] = toothAngle(drv.guideTeeth);
    // tension
    cx[3] = cx[2] + drv.cageLength * Math.cos(phi);
    cy[3] = cy[2] + drv.cageLength * Math.sin(phi);
    rho[3] = this.tensionRadius();
    this.da[3] = toothAngle(drv.tensionTeeth);

    // S0 ring->cog, S1 cog->guide, S2 guide->tension, S3 tension->ring
    for (let s = 0; s < 4; s++) {
      const a = s;
      const b = (s + 1) % 4;
      if (
        !beltTangentInto(cx[a], cy[a], rho[a], cx[b], cy[b], rho[b], this.tg, 4 * s)
      ) {
        return false;
      }
    }
    return true;
  }

  /** Sweep of element e (0 ring, 1 cog, 2 guide, 3 tension) from the scratch */
  private sweep(e: number): number {
    const tg = this.tg;
    // entry: end of the span arriving at e, exit: start of span leaving e
    const sIn = (e + 3) % 4;
    const sOut = e;
    const thIn = Math.atan2(tg[4 * sIn + 3] - this.cy[e], tg[4 * sIn + 2] - this.cx[e]);
    const thOut = Math.atan2(tg[4 * sOut + 1] - this.cy[e], tg[4 * sOut] - this.cx[e]);
    return arcSweep(thIn, thOut, this.rho[e] < 0 ? -1 : 1);
  }

  /** Loop length (mm). +Infinity if the geometry is invalid. */
  pathLength(phi: number, Rring: number, Rcog: number, pitch: number): number {
    if (!this.layout(phi, Rring, Rcog)) {
      return Infinity;
    }
    const tg = this.tg;
    let l = 0;
    for (let s = 0; s < 4; s++) {
      l += Math.hypot(tg[4 * s + 2] - tg[4 * s], tg[4 * s + 3] - tg[4 * s + 1]);
    }
    for (let e = 0; e < 4; e++) {
      const sw = this.sweep(e);
      if (sw > MAX_SWEEP) {
        return Infinity;
      }
      l += (sw / this.da[e]) * pitch;
    }
    return l;
  }

  buildPath(phi: number, Rring: number, Rcog: number, pitch: number): ChainPath | null {
    if (!this.layout(phi, Rring, Rcog)) {
      return null;
    }
    const els = this.elements(phi, Rring, Rcog);
    const tg = this.tg;
    const pa: BikeGearingPoint[] = [];
    const pb: BikeGearingPoint[] = [];
    for (let s = 0; s < 4; s++) {
      pa.push(new BikeGearingPoint(tg[4 * s], tg[4 * s + 1]));
      pb.push(new BikeGearingPoint(tg[4 * s + 2], tg[4 * s + 3]));
    }
    const segs: Segment[] = [
      lineSeg(pa[0], pb[0]),
      arcSeg("cog", els[1], pb[0], pa[1], pitch),
      lineSeg(pa[1], pb[1]),
      arcSeg("guide", els[2], pb[1], pa[2], pitch),
      lineSeg(pa[2], pb[2]),
      arcSeg("tension", els[3], pb[2], pa[3], pitch),
      lineSeg(pa[3], pb[3]),
      arcSeg("ring", els[0], pb[3], pa[0], pitch),
    ];
    for (const seg of segs) {
      if (seg.kind === "arc" && seg.sweep > MAX_SWEEP) {
        return null;
      }
    }
    return new ChainPath(segs, pitch);
  }

  private samples(Rring: number, Rcog: number, pitch: number): number[] {
    const n = DERAILLEUR_CONSTANTS.CAGE_SAMPLES;
    const ls: number[] = [];
    for (let i = 0; i < n; i++) {
      const phi = this.phiMin + ((this.phiMax - this.phiMin) * i) / (n - 1);
      ls.push(this.pathLength(phi, Rring, Rcog, pitch));
    }
    return ls;
  }

  private sampleStatus(ls: number[], target: number): CageStatus {
    const n = ls.length;
    if (ls[n - 1] < target - DERAILLEUR_CONSTANTS.CAGE_TOLERANCE_MM) {
      return "chainTooLong";
    }
    for (let i = n - 1; i >= 0; i--) {
      if (ls[i] <= target) {
        return "ok";
      }
    }
    return ls.some((l) => Number.isFinite(l)) ? "chainTooShort" : "invalid";
  }

  /**
   * Cage angle such that the loop length equals the chain length.
   * The spring swings the cage rearward (phi up) until the chain is taut:
   * the answer is the LARGEST phi with L(phi) <= N * pitch.
   */
  solveCage(
    Rring: number,
    Rcog: number,
    N: number,
    pitch: number,
    phiPrev: number
  ): CageSolution {
    const target = N * pitch;
    const tol = DERAILLEUR_CONSTANTS.CAGE_TOLERANCE_MM;
    const n = DERAILLEUR_CONSTANTS.CAGE_SAMPLES;
    const ls = this.samples(Rring, Rcog, pitch);
    const phiAt = (i: number) =>
      this.phiMin + ((this.phiMax - this.phiMin) * i) / (n - 1);
    const status = this.sampleStatus(ls, target);

    let phi = phiPrev;
    let slackMm = 0;
    if (status === "invalid") {
      return { phi: phiPrev, status, slackMm: 0, path: null };
    } else if (status === "chainTooLong") {
      phi = this.phiMax;
      slackMm = target - ls[n - 1];
    } else if (status === "chainTooShort") {
      // smallest valid phi: first finite sample, refined toward the validity edge
      let i = 0;
      while (!Number.isFinite(ls[i])) {
        i++;
      }
      phi = phiAt(i);
      let l = ls[i];
      if (i > 0) {
        let lo = phiAt(i - 1);
        let hi = phi;
        for (let k = 0; k < DERAILLEUR_CONSTANTS.CAGE_BISECT_ITER; k++) {
          const mid = (lo + hi) / 2;
          const lm = this.pathLength(mid, Rring, Rcog, pitch);
          if (Number.isFinite(lm)) {
            hi = mid;
            l = lm;
          } else {
            lo = mid;
          }
        }
        phi = hi;
      }
      slackMm = target - l;
    } else {
      let i = n - 1;
      while (i >= 0 && !(ls[i] <= target)) {
        i--;
      }
      if (i === n - 1) {
        phi = this.phiMax;
      } else {
        let lo = phiAt(i);
        let hi = phiAt(i + 1);
        phi = lo;
        for (let k = 0; k < DERAILLEUR_CONSTANTS.CAGE_BISECT_ITER; k++) {
          const mid = (lo + hi) / 2;
          const l = this.pathLength(mid, Rring, Rcog, pitch);
          if (l <= target) {
            lo = mid;
          } else {
            hi = mid;
          }
          phi = lo;
          if (Math.abs(l - target) < tol) {
            phi = mid;
            break;
          }
        }
      }
    }

    const path = this.buildPath(phi, Rring, Rcog, pitch);
    if (!path) {
      return { phi: phiPrev, status: "invalid", slackMm: 0, path: null };
    }
    if (status === "chainTooLong" && slackMm > 1e-3) {
      // the bottom span sags as a catenary
      const s3 = path.segs[6];
      if (s3.kind === "line") {
        const pts = BikeGearingCatenary.getCatenaryPoints(s3.p0, s3.p1, s3.len + slackMm);
        const segs = path.segs.slice();
        segs[6] = polySeg(pts);
        return { phi, status, slackMm, path: new ChainPath(segs, pitch) };
      }
    }
    return { phi, status, slackMm, path };
  }

  /** Cage status for a gear (same min/max test as solveCage, no bisection) */
  gearStatus(fi: number, ri: number, N: number, pitch: number): CageStatus {
    const drv = this.state.drv;
    const Rring = pitchRadius(drv.chainrings[fi]);
    const Rcog = pitchRadius(drv.cassette[ri]);
    return this.sampleStatus(this.samples(Rring, Rcog, pitch), N * pitch);
  }
}
