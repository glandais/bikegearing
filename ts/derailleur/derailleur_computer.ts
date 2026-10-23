import { DERAILLEUR_CONSTANTS, TWO_PI } from "../constants.js";
import { roundHuman, toDegreesHuman } from "../math.js";
import BikeGearingState from "../state.js";
import { ChainPath, mod, mod2PI, wrapHalf } from "./chain_path.js";
import type { ArcName } from "./chain_path.js";
import DerailleurGeometry from "./derailleur_geometry.js";
import { effToothAngle, pitchRadius } from "./gearing.js";

export type ShiftSide = "front" | "rear";

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Kinematic belt model for derailleur mode.
 * The chain is a closed taut loop (ring, cog, guide, tension). Rivets are
 * placed along the loop from chainPhase, which is advanced by the crank and
 * snapped to the ring seats. Cog and pulley angles are derived from rivets.
 */
export default class DerailleurComputer {
  state: BikeGearingState;
  geometry: DerailleurGeometry;
  /** soft cog re-seating after a rear shift */
  cogSnapSoft: boolean = false;

  constructor(state: BikeGearingState, geometry: DerailleurGeometry) {
    this.state = state;
    this.geometry = geometry;
  }

  reset(): void {
    this.state.drv.resetKinematics();
    this.cogSnapSoft = false;
    this.compute(0);
  }

  /** Effective pitch radius (lerped during a shift) */
  effRadius(side: ShiftSide): number {
    const drv = this.state.drv;
    const teeth = side === "front" ? drv.chainrings : drv.cassette;
    const index = side === "front" ? drv.frontIndex : drv.rearIndex;
    const shift = side === "front" ? drv.frontShift : drv.rearShift;
    if (!shift) {
      return pitchRadius(teeth[index]);
    }
    const toR = pitchRadius(teeth[shift.toIndex]);
    return shift.fromR + (toR - shift.fromR) * smoothstep(shift.progress);
  }

  shift(side: ShiftSide, dir: number): void {
    const drv = this.state.drv;
    const shift = side === "front" ? drv.frontShift : drv.rearShift;
    const current = shift
      ? shift.toIndex
      : side === "front"
        ? drv.frontIndex
        : drv.rearIndex;
    this.shiftSide(side, current + dir);
  }

  shiftTo(fi: number, ri: number): void {
    this.shiftSide("front", fi);
    this.shiftSide("rear", ri);
  }

  private shiftSide(side: ShiftSide, target: number): void {
    const state = this.state;
    const drv = state.drv;
    const count = side === "front" ? drv.chainrings.length : drv.cassette.length;
    const index = Math.max(0, Math.min(count - 1, Math.round(target)));
    const shift = side === "front" ? drv.frontShift : drv.rearShift;
    const current = shift
      ? shift.toIndex
      : side === "front"
        ? drv.frontIndex
        : drv.rearIndex;
    if (index === current) {
      return;
    }
    const instant =
      state.paused ||
      Math.abs(state.rotationSpeed) < 1 ||
      state.simulationSpeed === 0;
    const newShift = {
      fromR: this.effRadius(side),
      toIndex: index,
      progress: instant ? 1 : 0,
    };
    if (side === "front") {
      drv.frontShift = newShift;
    } else {
      drv.rearShift = newShift;
    }
  }

  private advanceShift(side: ShiftSide, du: number, animated: boolean): void {
    const drv = this.state.drv;
    const shift = side === "front" ? drv.frontShift : drv.rearShift;
    if (!shift) {
      return;
    }
    shift.progress +=
      Math.abs(du) /
      (DERAILLEUR_CONSTANTS.SHIFT_TRAVEL_LINKS * this.state.halfLinkChain);
    if (shift.progress >= 1) {
      if (side === "front") {
        drv.frontIndex = shift.toIndex;
        drv.frontShift = null;
        drv.snapSoft = animated;
      } else {
        drv.rearIndex = shift.toIndex;
        drv.rearShift = null;
        this.cogSnapSoft = animated;
      }
    }
  }

  /**
   * Angle (about the element center) of the rivet nearest the middle of an
   * arc, if it sits at least 0.3 pitch from both ends.
   */
  private midRivetAngle(
    path: ChainPath,
    name: ArcName,
    base: number,
    pitchEff: number
  ): number | null {
    const arc = path.arc(name);
    if (!arc) {
      return null;
    }
    const [u0, u1] = path.arcRange(name);
    const margin = 0.3 * path.pitch;
    if (u1 - u0 < 2 * margin) {
      return null;
    }
    const um = (u0 + u1) / 2;
    const k = Math.round(mod(um - base, path.length) / pitchEff);
    const u = mod(base + k * pitchEff, path.length);
    if (u < u0 + margin || u > u1 - margin) {
      return null;
    }
    const pt = path.pointAt(u);
    return Math.atan2(pt.y - arc.el.c.y, pt.x - arc.el.c.x);
  }

  compute(dtchrono: number): void {
    try {
      this.computeInternal(dtchrono);
    } catch (e) {
      console.error("Derailleur computation error:", e);
      this.state.drv.cageStatus = "invalid";
    }
  }

  private computeInternal(dtchrono: number): void {
    const state = this.state;
    const drv = state.drv;
    const start = performance.now();
    const animated = dtchrono > 0;

    // 1. time and crank
    const dt = (state.simulationSpeed * dtchrono) / 1000;
    state.t += dt;
    const dfa = (dt * state.rotationSpeed * TWO_PI) / 60;
    drv.crankAngle += dfa;

    // 2. chain travel (material moves toward decreasing u when rpm > 0)
    const p = state.halfLinkChain;
    const N = drv.chainLinks;
    const loop = N * p;
    const fdaEff = effToothAngle(this.effRadius("front"));
    const du = -(dfa / fdaEff) * p;
    drv.chainPhase += du;

    // 3. shifts (completed instantly when the crank is (nearly) stopped)
    const rearShifting = drv.rearShift !== null;
    const instantShift =
      Math.abs(state.rotationSpeed) < 1 || state.simulationSpeed === 0;
    const shiftAnimated = animated && !instantShift;
    if (instantShift) {
      for (const shift of [drv.frontShift, drv.rearShift]) {
        if (shift) {
          shift.progress = 1;
        }
      }
    }
    this.advanceShift("front", du, shiftAnimated);
    this.advanceShift("rear", du, shiftAnimated);
    const Rring = this.effRadius("front");
    const Rcog = this.effRadius("rear");

    // 4. cage
    const res = this.geometry.solveCage(Rring, Rcog, N, p, drv.cagePhi);
    drv.cageStatus = res.status;
    const path = res.path;
    if (res.status === "invalid" || !path) {
      this.updateReadouts(dtchrono, dfa, 0, start);
      return;
    }
    drv.cagePhi = res.phi;
    drv.slackMm = res.slackMm;
    drv.path = path;
    drv.pathLength = path.length;
    drv.G = this.geometry.guideCenter(Rcog);
    drv.T = this.geometry.tensionCenter(drv.G, res.phi);

    // scale != 1 only when the chain is too short (stretched links)
    const scale = path.length / loop;

    // 5. ring snap
    let snapDu = 0;
    const ring = path.arc("ring");
    if (!drv.frontShift && ring) {
      const [u0, u1] = path.arcRange("ring");
      const fda = ring.el.da;
      const um = (u0 + u1) / 2;
      const k = Math.round(mod(um / scale - drv.chainPhase, loop) / p);
      const uk = mod(drv.chainPhase + k * p, loop) * scale;
      const pt = path.pointAt(uk);
      const thk = Math.atan2(pt.y - ring.el.c.y, pt.x - ring.el.c.x);
      // seats are at crankAngle - i * fda
      const r = wrapHalf(thk - drv.crankAngle, fda);
      const f =
        drv.snapSoft && animated ? DERAILLEUR_CONSTANTS.SNAP_SOFT_FACTOR : 1;
      // th = thIn - (uLocal / p) * fda : moving by du changes th by -(du/p)*fda
      snapDu = f * (r / fda) * p;
      drv.chainPhase += snapDu;
      if (Math.abs(r) < 0.02 * fda || f === 1) {
        drv.snapSoft = false;
      }
    }

    // 6. rivets
    drv.chainPhase = mod(drv.chainPhase, loop);
    const pitchEff = path.length / N;
    const base = drv.chainPhase * scale;
    const rivets = [];
    for (let k = 0; k < N; k++) {
      rivets.push(path.pointAt(mod(base + k * pitchEff, path.length)));
    }
    drv.rivets = rivets;

    // 7. seat angles, anti-aliased by prediction
    const travel = du + snapDu;
    const seatAngle = (name: ArcName, aPrev: number, soft: number): number => {
      const arc = path.arc(name);
      if (!arc) {
        return aPrev;
      }
      const el = arc.el;
      const aPred = aPrev - el.sigma * (travel / p) * el.da;
      const thm = this.midRivetAngle(path, name, base, pitchEff);
      if (thm === null) {
        return aPred;
      }
      const corr = wrapHalf(thm - aPred, el.da);
      if (name === "cog" && this.cogSnapSoft && Math.abs(corr) < 0.02 * el.da) {
        this.cogSnapSoft = false;
      }
      return aPred + soft * corr;
    };
    const cogPrev = drv.cogAngle;
    let cogNew: number;
    if (drv.rearShift || (rearShifting && shiftAnimated)) {
      const arc = path.arc("cog");
      cogNew = arc ? cogPrev - (travel / p) * arc.el.da : cogPrev;
    } else {
      const soft =
        this.cogSnapSoft && animated ? DERAILLEUR_CONSTANTS.SNAP_SOFT_FACTOR : 1;
      if (soft === 1) {
        this.cogSnapSoft = false;
      }
      cogNew = seatAngle("cog", cogPrev, soft);
    }
    drv.guideAngle = mod2PI(seatAngle("guide", drv.guideAngle, 1));
    drv.tensionAngle = mod2PI(seatAngle("tension", drv.tensionAngle, 1));

    // 8. freehub: the wheel is driven only forward
    const dCog = cogNew - cogPrev;
    drv.cogAngle = mod2PI(cogNew);
    let dWheel = 0;
    if (dCog > 0) {
      dWheel = dCog;
      drv.wheelAngle = mod2PI(drv.wheelAngle + dCog);
    }
    drv.crankAngle = mod2PI(drv.crankAngle);

    this.updateReadouts(dtchrono, dfa, dWheel, start);
  }

  private updateReadouts(
    dtchrono: number,
    dfa: number,
    dWheel: number,
    start: number
  ): void {
    const state = this.state;
    const drv = state.drv;
    if (dtchrono === 0 || dWheel === 0) {
      state.speedkmh = 0;
    } else {
      state.speedkmh =
        ((DERAILLEUR_CONSTANTS.WHEEL_CIRC_MM / 1e6) * (dWheel / TWO_PI)) /
        (dtchrono / 3.6e6);
    }
    if (dtchrono === 0) {
      state.rpm = 0;
    } else {
      state.rpm = dfa / TWO_PI / (dtchrono / (1000 * 60));
    }
    state.computeLog =
      "phi=" +
      toDegreesHuman(drv.cagePhi) +
      "° " +
      drv.cageStatus +
      " " +
      roundHuman(performance.now() - start, 1) +
      "ms";
  }
}
