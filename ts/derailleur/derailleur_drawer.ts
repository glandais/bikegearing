import { DERAILLEUR_CONSTANTS, TWO_PI } from "../constants.js";
import BikeGearingCogsDrawer, { BikeGearingCogs } from "../cogs_drawer.js";
import type { CogsStyle } from "../cogs_drawer.js";
import BikeGearingState from "../state.js";
import type { CameraOffset, Ctx2D } from "../types.js";
import { pitchRadius, toothAngle } from "./gearing.js";

// Forward reference for BikeGearingDrawer to avoid circular dependency
export interface DrawerHelpers {
  interactive: {
    cameraOffset: CameraOffset;
    cameraZoom: number;
    worldWidth: number;
  };
}

const INACTIVE_STYLE: CogsStyle = { fill: null, stroke: "#bbb", label: false };
const SOURCE_STYLE: CogsStyle = { fill: "#eee", label: false };
const PULLEY_STYLE: CogsStyle = {
  fill: "#2c2e32",
  stroke: "#000",
  label: false,
};
const DEG = Math.PI / 180;

type Stops = ReadonlyArray<readonly [number, string]>;

/**
 * Rear derailleur body layout (Shimano Shadow RD style), in mm before the
 * per-preset scale k. Canvas axes: x towards the front of the bike, y down.
 * The B-knuckle swings about the B pivot to follow the body (like the real
 * B-spring) and the P-knuckle stays parallel to it; the parallelogram links
 * keep a minimum visible length, as lateral travel is out of the view plane.
 */
const RD = {
  /** direct-mount B-link bolt on the frame hanger (world, from rear axle) */
  mountX: -8,
  mountY: 14,
  /** B-knuckle, relative to the B pivot H */
  b1: [-15, 6],
  b2: [-21, 14],
  bBody: [-18, 10],
  bTail: [-28, 2],
  cableStop: [-11, -8],
  limitH: [-24.5, 0],
  limitL: [-28.5, 4],
  /** P-knuckle, relative to the cage pivot G (= guide pulley axle) */
  p1: [-4, -12],
  p2: [-10, -4],
  pc: [-9, -9],
  /** front lobe of the P-knuckle casting, relative to G */
  pFront: [4, -7],
  /** outer link half widths at the B and P ends */
  linkB: 5,
  linkP: 9,
  /** minimum visible outer link length (scaled by k) */
  minLink: 26,
  /** angle of H->G (deg) at which the body is drawn unrotated */
  restAngle: 80,
  /** body swing per unit of H->G angle change, and its limit (deg) */
  swingGain: 1.6,
  maxSwing: 35,
  /** projected link length under which the logo is hidden */
  logoMinLength: 18,
} as const;

/** Body pivots in world coordinates for the current frame */
interface Linkage {
  /** swing of the B- and P-knuckles about their pivots */
  rot: number;
  b1x: number;
  b1y: number;
  b2x: number;
  b2y: number;
  /** outer link P end (after minimum length extension) */
  p1x: number;
  p1y: number;
  /** extension of the P pivots, in the P-knuckle frame (unrotated, /k) */
  ex: number;
  ey: number;
}

/** Body scale per RD preset (an MTB 1x clutch RD is a larger unit) */
const RD_SCALE: Record<string, number> = { "1x": 1.45 };

const RD_LABEL: Record<string, string> = {
  short: "ULTEGRA",
  medium: "ULTEGRA",
  long: "GRX",
  "1x": "DEORE XT",
};

const BOLT_STOPS: Stops = [
  [0, "#eef0f2"],
  [0.55, "#b4b9bf"],
  [1, "#5d6268"],
];
const HANGER_STOPS: Stops = [
  [0, "#c4c9cf"],
  [0.5, "#a3a8af"],
  [1, "#7c8189"],
];
const KNUCKLE_STOPS: Stops = [
  [0, "#2a2c30"],
  [0.3, "#53575e"],
  [0.45, "#3d4046"],
  [1, "#1c1e21"],
];
const LINK_STOPS: Stops = [
  [0, "#565b64"],
  [0.25, "#3e424a"],
  [0.6, "#2a2d33"],
  [1, "#181a1d"],
];
const CAGE_STOPS: Stops = [
  [0, "#62676e"],
  [0.45, "#454950"],
  [1, "#2a2d31"],
];

export default class DerailleurDrawer {
  state: BikeGearingState;
  ctx: Ctx2D;
  cogsDrawer: BikeGearingCogsDrawer;
  helpers: DrawerHelpers;
  /** gradients built in local frames, so they can be reused every frame */
  private gradients = new Map<string, CanvasGradient>();
  /** outline width (world units) and level of detail for the current frame */
  private lw = 0.45;
  private px = 2;
  private detail = true;

  constructor(
    state: BikeGearingState,
    ctx: Ctx2D,
    cogsDrawer: BikeGearingCogsDrawer,
    helpers: DrawerHelpers,
  ) {
    this.state = state;
    this.ctx = ctx;
    this.cogsDrawer = cogsDrawer;
    this.helpers = helpers;
  }

  /** Draw a stack of cogs, largest first */
  drawStack(
    x: number,
    y: number,
    teeth: number[],
    angle: number,
    index: number,
    target: number | null,
  ): void {
    const active = target ?? index;
    for (let i = teeth.length - 1; i >= 0; i--) {
      if (i === active) {
        continue;
      }
      const n = teeth[i];
      const style =
        target !== null && i === index ? SOURCE_STYLE : INACTIVE_STYLE;
      this.cogsDrawer.drawCogsAt(
        x,
        y,
        new BikeGearingCogs(n, pitchRadius(n), angle, toothAngle(n)),
        style,
      );
    }
    // active cog on top
    const n = teeth[active];
    this.cogsDrawer.drawCogsAt(
      x,
      y,
      new BikeGearingCogs(n, pitchRadius(n), angle, toothAngle(n)),
    );
  }

  // ---------------------------------------------------------------- helpers

  private linear(
    key: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    stops: Stops,
  ): CanvasGradient {
    let g = this.gradients.get(key);
    if (!g) {
      g = this.ctx.createLinearGradient(x0, y0, x1, y1);
      for (const [o, c] of stops) {
        g.addColorStop(o, c);
      }
      this.gradients.set(key, g);
    }
    return g;
  }

  /** Pixels per world unit and on-screen orientation of the current frame */
  private updateLod(): void {
    const m = this.ctx.getTransform();
    this.px = Math.hypot(m.a, m.b);
    this.lw = Math.max(0.45, 0.8 / this.px);
    this.detail = this.px >= 1.5;
  }

  /** True when the local x axis points left on screen (text would be upside down) */
  private flipped(): boolean {
    return this.ctx.getTransform().a < 0;
  }

  /**
   * Closed tapered outline around circle A (radius ra) and circle B (radius
   * rb). pinch1/pinch2 pull the two sides inward (quadratic control offset).
   * Side 1 lies on the left of A->B when y points down (the "top" of a link
   * going down and forward).
   */
  taperPath(
    ax: number,
    ay: number,
    ra: number,
    bx: number,
    by: number,
    rb: number,
    pinch1 = 0,
    pinch2 = 0,
  ): void {
    const ctx = this.ctx;
    const dx = bx - ax;
    const dy = by - ay;
    const d = Math.hypot(dx, dy);
    ctx.beginPath();
    if (d <= Math.abs(ra - rb) + 1e-6) {
      // one circle contains the other
      if (ra >= rb) {
        ctx.arc(ax, ay, ra, 0, TWO_PI);
      } else {
        ctx.arc(bx, by, rb, 0, TWO_PI);
      }
      return;
    }
    const a = Math.atan2(dy, dx);
    const beta = Math.acos((ra - rb) / d);
    const s = Math.sin(a);
    const c = Math.cos(a);
    const a1 = a - beta;
    const a2 = a + beta;
    ctx.arc(ax, ay, ra, a2, a1 + TWO_PI);
    const s1x = bx + rb * Math.cos(a1);
    const s1y = by + rb * Math.sin(a1);
    const m1x = (ax + ra * Math.cos(a1) + s1x) / 2;
    const m1y = (ay + ra * Math.sin(a1) + s1y) / 2;
    ctx.quadraticCurveTo(m1x - pinch1 * s, m1y + pinch1 * c, s1x, s1y);
    ctx.arc(bx, by, rb, a1, a2);
    const e2x = ax + ra * Math.cos(a2);
    const e2y = ay + ra * Math.sin(a2);
    const m2x = (bx + rb * Math.cos(a2) + e2x) / 2;
    const m2y = (by + rb * Math.sin(a2) + e2y) / 2;
    ctx.quadraticCurveTo(m2x + pinch2 * s, m2y - pinch2 * c, e2x, e2y);
    ctx.closePath();
  }

  private circle(x: number, y: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, TWO_PI);
  }

  /**
   * Convex outline wrapping circles [x, y, r] given in clockwise screen
   * order (y down): outer tangents joined by arcs.
   */
  private roundedHull(cs: ReadonlyArray<readonly [number, number, number]>) {
    const ctx = this.ctx;
    const n = cs.length;
    const t: number[] = [];
    for (let i = 0; i < n; i++) {
      const [ax, ay, ra] = cs[i];
      const [bx, by, rb] = cs[(i + 1) % n];
      const d = Math.max(1e-6, Math.hypot(bx - ax, by - ay));
      const c = Math.max(-1, Math.min(1, (ra - rb) / d));
      t.push(Math.atan2(by - ay, bx - ax) - Math.acos(c));
    }
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const [x, y, r] = cs[i];
      ctx.arc(x, y, r, t[(i + n - 1) % n], t[i]);
    }
    ctx.closePath();
  }

  /** Fill (skipped in debug) and outline the current path */
  part(fill: string | CanvasGradient, stroke = "#08080a"): void {
    const ctx = this.ctx;
    if (!this.state.debug) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = this.lw;
    ctx.stroke();
  }

  /** Socket-head bolt: silver head with a hex socket */
  bolt(x: number, y: number, r: number, rot: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    let g = this.gradients.get("bolt" + r);
    if (!g) {
      g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
      for (const [o, c] of BOLT_STOPS) {
        g.addColorStop(o, c);
      }
      this.gradients.set("bolt" + r, g);
    }
    this.circle(0, 0, r);
    this.part(g, "#111");
    if (this.detail) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = rot + (i * Math.PI) / 3;
        ctx.lineTo(r * 0.42 * Math.cos(a), r * 0.42 * Math.sin(a));
      }
      ctx.closePath();
      ctx.fillStyle = "#1a1a1a";
      ctx.fill();
    }
    ctx.restore();
  }

  /** Small cross-head adjusting screw */
  screw(x: number, y: number, r: number): void {
    const ctx = this.ctx;
    this.circle(x, y, r);
    this.part("#9da2a8", "#111");
    ctx.beginPath();
    ctx.moveTo(x - r * 0.6, y);
    ctx.lineTo(x + r * 0.6, y);
    ctx.moveTo(x, y - r * 0.6);
    ctx.lineTo(x, y + r * 0.6);
    ctx.strokeStyle = "#2a2c30";
    ctx.lineWidth = r * 0.25;
    ctx.stroke();
  }

  // ------------------------------------------------------------------ cage

  /**
   * Cage outer plate in the cage frame (guide pulley at the origin, tension
   * pulley at (L, 0)). The top lobe stays small so the guide pulley web and
   * teeth stay visible; the lower lobe is a teardrop with a chain-retention
   * hook behind the tension pulley. grow inflates it for the back plate.
   */
  cagePath(L: number, Rg: number, Rt: number, grow: number, wide: boolean) {
    const ctx = this.ctx;
    const rG = 0.45 * Rg + 2 + grow;
    const rT = 0.64 * Rt + 2 + grow;
    const w = (wide ? 7 : 6) + grow * 0.6;
    const yw = -1;
    const c = 0.18 * L;
    const hook = Rt + 4.5 + grow;
    ctx.beginPath();
    ctx.arc(0, 0, rG, 60 * DEG, 300 * DEG);
    ctx.bezierCurveTo(
      rG * 0.5 + c * 0.866,
      -rG * 0.866 + c * 0.5,
      0.45 * L - c,
      yw - w,
      0.45 * L,
      yw - w,
    );
    ctx.bezierCurveTo(
      0.45 * L + c,
      yw - w,
      L - rT * 0.5 - c,
      -rT * 0.866,
      L - rT * 0.5,
      -rT * 0.866,
    );
    ctx.arc(L, 0, rT, 240 * DEG, 25 * DEG);
    // chain retention hook
    ctx.bezierCurveTo(
      L + hook * Math.cos(30 * DEG),
      hook * Math.sin(30 * DEG),
      L + (hook + 1.5) * Math.cos(55 * DEG),
      (hook + 1.5) * Math.sin(55 * DEG),
      L + hook * Math.cos(68 * DEG),
      hook * Math.sin(68 * DEG),
    );
    ctx.quadraticCurveTo(
      L + (rT + 1) * Math.cos(75 * DEG),
      (rT + 1) * Math.sin(75 * DEG),
      L + rT * Math.cos(95 * DEG),
      rT * Math.sin(95 * DEG),
    );
    ctx.arc(L, 0, rT, 95 * DEG, 125 * DEG);
    ctx.bezierCurveTo(
      L + rT * Math.cos(125 * DEG) - c * 0.82,
      rT * Math.sin(125 * DEG) - c * 0.57,
      0.45 * L + c,
      yw + w,
      0.45 * L,
      yw + w,
    );
    ctx.bezierCurveTo(
      0.45 * L - c,
      yw + w,
      rG * 0.5 + c * 0.866,
      rG * 0.866 - c * 0.5,
      rG * 0.5,
      rG * 0.866,
    );
    ctx.closePath();
  }

  private drawCageOuter(Rg: number, Rt: number, wide: boolean): void {
    const ctx = this.ctx;
    const drv = this.state.drv;
    const L = drv.cageLength;
    ctx.save();
    ctx.translate(drv.G.x, drv.G.y);
    ctx.rotate(drv.cagePhi);
    // soft drop shadow on the chain and pulleys
    ctx.save();
    ctx.translate(1.2, 1.2);
    this.cagePath(L, Rg, Rt, 0, wide);
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fill();
    ctx.restore();
    this.cagePath(L, Rg, Rt, 0, wide);
    this.part(this.linear("cage", 0, -16, 0, 16, CAGE_STOPS));
    if (this.detail) {
      // chamfer highlight
      ctx.strokeStyle = "rgba(255,255,255,0.13)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.save();
      ctx.translate(0.5 * L, -1);
      if (this.flipped()) {
        ctx.rotate(Math.PI);
      }
      ctx.font = "bold 2.6px sans-serif";
      ctx.fillStyle = "#a9aeb5";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(wide ? "SHADOW RD+" : "SHIMANO", 0, 0, 0.4 * L);
      ctx.restore();
    }
    if (drv.cageStatus === "chainTooShort") {
      // warning: red dashed outline of the cage plate, under the P-knuckle
      this.cagePath(L, Rg, Rt, 0.6, wide);
      ctx.strokeStyle = "#d01010";
      ctx.lineWidth = 1.2 / this.px;
      ctx.setLineDash([5 / this.px, 3 / this.px]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ body

  /** Hanger tab (frame part), drawn under the chain */
  private drawHanger(): void {
    const ctx = this.ctx;
    const debug = this.state.debug;
    this.taperPath(0, 0, 12, RD.mountX, RD.mountY, 7, 2.5, 2.5);
    this.part(this.linear("hanger", -12, -12, 10, 20, HANGER_STOPS), "#4a4e54");
    // thru-axle end
    this.circle(0, 0, 6);
    this.part("#5b6067", "#30343a");
    if (!debug) {
      this.circle(0, 0, 4);
      ctx.fillStyle = "#8d9299";
      ctx.fill();
    }
  }

  private drawHousing(sx: number, sy: number, k: number): void {
    const ctx = this.ctx;
    const x0 = this.state.cs * 0.42;
    // housing runs along the chainstay and loops into the B-knuckle stop
    const ex = sx + 1.5 * k;
    const ey = sy - 3 * k;
    ctx.beginPath();
    ctx.moveTo(x0, -6);
    ctx.lineTo(30, -7);
    ctx.bezierCurveTo(-2, -8, ex + 6 * k, ey - 20 * k, ex, ey);
    const key = "housing" + x0;
    ctx.lineCap = "round";
    {
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = this.linear(key, x0, 0, x0 - 40, 0, [
        [0, "rgba(17,17,17,0)"],
        [1, "#111"],
      ]);
      ctx.stroke();
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = this.linear(key + "h", x0, 0, x0 - 40, 0, [
        [0, "rgba(255,255,255,0)"],
        [1, "rgba(255,255,255,0.2)"],
      ]);
      ctx.stroke();
    }
    ctx.lineCap = "butt";
    // silver end cap ferrule
    const a = Math.atan2(ey - (ey - 20 * k), ex - (ex + 6 * k));
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.rect(-3 * k, -1.5 * k, 3 * k, 3 * k);
    this.part("#c8ccd1", "#222");
    ctx.restore();
  }

  /** B-knuckle, in its own frame (origin at the B pivot, scaled by k) */
  private drawBKnuckle(k: number): void {
    const ctx = this.ctx;
    const [bx, by] = RD.bBody;
    const [tx, ty] = RD.bTail;
    // tail carrying the limit screws (behind the main body)
    this.taperPath(bx, by, 6, tx, ty, 4.5, 0, 0);
    this.part("#2b2d31");
    this.taperPath(0, 0, 9.5, bx, by, 8, 1.5, 1.5);
    this.part(this.linear("knuckleB", 0, -10, 0, 18, KNUCKLE_STOPS));
    if (this.detail) {
      // b-tension screw against a small tab at the rear tail
      ctx.save();
      ctx.translate(tx - 1, ty + 4);
      ctx.rotate(135 * DEG);
      ctx.beginPath();
      ctx.rect(-0.9, 0, 1.8, 4);
      this.part("#9da2a8", "#222");
      this.screw(0, 0, 1.7);
      ctx.restore();
      this.screw(RD.limitH[0], RD.limitH[1], 1.5);
      this.screw(RD.limitL[0], RD.limitL[1], 1.5);
      if (this.px * k * 1.5 > 6) {
        ctx.font = "bold 1.5px sans-serif";
        ctx.fillStyle = "#c9cdd2";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("H", RD.limitH[0] + 2.6, RD.limitH[1] - 1.4);
        ctx.fillText("L", RD.limitL[0] - 2.6, RD.limitL[1] + 1);
      }
    }
    // cable stop boss
    const [cx, cy] = RD.cableStop;
    this.taperPath(cx, cy, 3.4, -5, -3, 5, 0, 0);
    this.part("#26282c");
  }

  /**
   * P-knuckle casting in its own frame (origin G, rotated with the body,
   * scaled by k): one sculpted piece wrapping both link pivots (moved by the
   * link extension ex, ey) and the cage pivot boss.
   */
  private drawPKnuckle(clutch: boolean, ex: number, ey: number): void {
    const [x1, y1] = RD.p1;
    const [x2, y2] = RD.p2;
    const [fx, fy] = RD.pFront;
    const rp = clutch ? 4.6 : 4;
    this.roundedHull([
      [x1 + ex, y1 + ey, rp],
      [fx + ex * 0.5, fy + ey * 0.5, 3],
      [0, 0, 6],
      [x2 + ex, y2 + ey, rp],
    ]);
    this.part(this.linear("knuckleP", 0, -18, 0, 6, KNUCKLE_STOPS));
    if (this.detail) {
      // casting highlight along the front edge
      this.ctx.strokeStyle = "rgba(255,255,255,0.12)";
      this.ctx.lineWidth = this.lw * 1.5;
      this.ctx.stroke();
    }
    if (clutch) {
      // Shadow RD+ clutch cap with its cover screws
      const cx = (x1 + x2 + ex * 2) / 3;
      const cy = (y1 + y2 + ey * 2) / 3 + 1;
      const r = 4.4;
      this.circle(cx, cy, r);
      this.part(this.linear("clutchCap", 0, -12, 0, 2, LINK_STOPS), "#000");
      if (this.detail) {
        for (let i = 0; i < 3; i++) {
          const a = (i * 120 + 30) * DEG;
          this.circle(
            cx + (r - 1.2) * Math.cos(a),
            cy + (r - 1.2) * Math.sin(a),
            0.55,
          );
          this.part("#8c9198", "#111");
        }
      }
    }
  }

  /**
   * Clutch ON/OFF lever on the outer face of the P-knuckle, beside the link
   * end, pointing forward and up along the knuckle's front edge.
   */
  private drawClutchLever(k: number, ex: number, ey: number): void {
    const ctx = this.ctx;
    const len = 11 / k;
    ctx.save();
    // anchored on the knuckle's forward face, clear of the link end
    ctx.translate(3 + ex * 0.5, -3 + ey * 0.5);
    ctx.rotate(-30 * DEG);
    ctx.beginPath();
    ctx.moveTo(0, -1.1);
    ctx.lineTo(len, -0.9);
    ctx.arc(len, 0.4, 1.3, -90 * DEG, 90 * DEG);
    ctx.lineTo(0, 1.5);
    ctx.arc(0, 0.2, 1.3, 90 * DEG, 270 * DEG);
    ctx.closePath();
    this.part("#8c9198", "#222");
    if (this.detail && this.px * k * 1.4 > 5) {
      ctx.font = "bold 1.4px sans-serif";
      ctx.fillStyle = "#1d1f22";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ON", len * 0.6, 0.3);
    }
    ctx.restore();
  }

  /**
   * Sculpted outer link from B1 to P1 (world points), with a recessed logo
   * panel, rivet heads and the cable anchor. Returns nothing; draws in a
   * frame aligned with the link (x along the link, -y on its top side).
   */
  private drawOuterLink(
    b1x: number,
    b1y: number,
    p1x: number,
    p1y: number,
    k: number,
    label: string,
    sx: number,
    sy: number,
  ): void {
    const ctx = this.ctx;
    const d = Math.hypot(p1x - b1x, p1y - b1y);
    const a = Math.atan2(p1y - b1y, p1x - b1x);
    const hb = RD.linkB * k;
    const hp = RD.linkP * k;
    ctx.save();
    ctx.translate(b1x, b1y);
    ctx.rotate(a);
    const ax = 0.8 * d;
    const ay = -(hb + 0.8 * (hp - hb)) + 2.2 * k;
    this.taperPath(0, 0, hb, d, 0, hp, 0, 3 * k);
    this.part(this.linear("link" + k, 0, -hp, 0, hp, LINK_STOPS));
    if (this.detail && !this.state.debug) {
      // crisp bevel along the straight top edge
      const beta = Math.acos(Math.max(-1, Math.min(1, (hb - hp) / d)));
      ctx.beginPath();
      ctx.moveTo(hb * Math.cos(-beta), hb * Math.sin(-beta));
      ctx.lineTo(d + hp * Math.cos(-beta), hp * Math.sin(-beta));
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = this.lw * 1.6;
      ctx.stroke();
      // short exposed inner cable from the ferrule tip, just inside the
      // top edge, into the anchor bolt
      const c = Math.cos(a);
      const s = Math.sin(a);
      const lx = (sx - b1x) * c + (sy - b1y) * s;
      const ly = -(sx - b1x) * s + (sy - b1y) * c;
      const yc = -(hb + 0.15 * (hp - hb)) + 1.2 * k;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(Math.max(lx, 0) + 2 * k, yc, 0.3 * d, yc);
      ctx.lineTo(ax, ay - 0.6 * k);
      ctx.strokeStyle = "#9aa0a6";
      ctx.lineWidth = 0.4;
      ctx.stroke();
      if (d > RD.logoMinLength) {
        // recessed panel and logo
        const x0 = 0.22 * d;
        const x1 = 0.7 * d;
        const r0 = hb + 0.22 * (hp - hb) - 1.8 * k;
        const r1 = hb + 0.7 * (hp - hb) - 1.8 * k;
        this.taperPath(x0, 0.3 * k, r0, x1, 0.3 * k, r1, 0, 1.5 * k);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        ctx.lineWidth = this.lw;
        ctx.stroke();
        ctx.save();
        ctx.translate(0.46 * d, 0.2 * k);
        if (this.flipped()) {
          ctx.rotate(Math.PI);
        }
        const fs = Math.min(3.2 * k, 0.11 * d);
        ctx.font = "bold " + fs.toFixed(2) + "px sans-serif";
        ctx.fillStyle = "#b3b9c0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, 0, 0, x1 - x0);
        ctx.restore();
      }
      // cable anchor washer plate + bolt
      ctx.beginPath();
      ctx.rect(ax - 2 * k, ay - 1.5 * k, 4 * k, 3 * k);
      this.part("#9ea3a9", "#222");
    }
    this.bolt(ax, ay, 1.3 * k, 0.3);
    // rivet heads
    this.circle(0, 0, 1.6 * k);
    this.part("#c8ccd1", "#222");
    this.circle(d, 0, 1.6 * k);
    this.part("#c8ccd1", "#222");
    ctx.restore();
  }

  /**
   * Body pivots for the current frame. The B-knuckle swings about the B
   * pivot by the angle of H->G minus its rest angle (clamped), the P-knuckle
   * stays parallel to it, and when the projected outer link would get too
   * short its P end is pushed along H->G to keep a minimum visible length.
   */
  private linkage(k: number): Linkage {
    const G = this.state.drv.G;
    const hx = DERAILLEUR_CONSTANTS.HANGER_X;
    const hy = DERAILLEUR_CONSTANTS.HANGER_Y;
    const ang = Math.atan2(G.y - hy, G.x - hx);
    const max = RD.maxSwing * DEG;
    const rot = Math.max(
      -max,
      Math.min(max, (ang - RD.restAngle * DEG) * RD.swingGain),
    );
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const tx = (o: number, p: readonly number[]) =>
      o + k * (p[0] * c - p[1] * s);
    const ty = (o: number, p: readonly number[]) =>
      o + k * (p[0] * s + p[1] * c);
    const b1x = tx(hx, RD.b1);
    const b1y = ty(hy, RD.b1);
    let p1x = tx(G.x, RD.p1);
    let p1y = ty(G.y, RD.p1);
    // extend along H->G: solve |v + t u| = minLink for t >= 0
    const ul = Math.hypot(G.x - hx, G.y - hy) || 1;
    const ux = (G.x - hx) / ul;
    const uy = (G.y - hy) / ul;
    const vx = p1x - b1x;
    const vy = p1y - b1y;
    const m = RD.minLink * k;
    const vu = vx * ux + vy * uy;
    const t = Math.max(
      0,
      -vu + Math.sqrt(Math.max(0, vu * vu - vx * vx - vy * vy + m * m)),
    );
    p1x += t * ux;
    p1y += t * uy;
    return {
      rot,
      b1x,
      b1y,
      b2x: tx(hx, RD.b2),
      b2y: ty(hy, RD.b2),
      p1x,
      p1y,
      // extension back in the (unrotated, unscaled) P-knuckle frame
      ex: (t * (ux * c + uy * s)) / k,
      ey: (t * (-ux * s + uy * c)) / k,
    };
  }

  /** Thin line-only derailleur for debug mode */
  private drawRdDebug(Rg: number, Rt: number, k: number): void {
    const ctx = this.ctx;
    const drv = this.state.drv;
    const G = drv.G;
    const hx = DERAILLEUR_CONSTANTS.HANGER_X;
    const hy = DERAILLEUR_CONSTANTS.HANGER_Y;
    const lk = this.linkage(k);
    ctx.save();
    ctx.lineWidth = 0.3;
    ctx.strokeStyle = drv.cageStatus === "chainTooShort" ? "#d01010" : "#999";
    ctx.translate(G.x, G.y);
    ctx.rotate(drv.cagePhi);
    this.cagePath(drv.cageLength, Rg, Rt, 0, drv.rdPresetId === "1x");
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.lineWidth = 0.3;
    ctx.strokeStyle = "#999";
    ctx.beginPath();
    ctx.moveTo(lk.b1x, lk.b1y);
    ctx.lineTo(lk.p1x, lk.p1y);
    ctx.lineTo(lk.p1x + (lk.b2x - lk.b1x), lk.p1y + (lk.b2y - lk.b1y));
    ctx.lineTo(lk.b2x, lk.b2y);
    ctx.closePath();
    ctx.moveTo(hx + 3, hy);
    ctx.arc(hx, hy, 3, 0, TWO_PI);
    ctx.moveTo(G.x + 3, G.y);
    ctx.arc(G.x, G.y, 3, 0, TWO_PI);
    ctx.moveTo(drv.T.x + 3, drv.T.y);
    ctx.arc(drv.T.x, drv.T.y, 3, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }

  drawRd(Rg: number, Rt: number): void {
    const ctx = this.ctx;
    const drv = this.state.drv;
    const k = RD_SCALE[drv.rdPresetId] ?? 1.3;
    if (this.state.debug) {
      this.drawRdDebug(Rg, Rt, k);
      return;
    }
    const clutch = drv.rdPresetId === "1x";
    const G = drv.G;
    const T = drv.T;
    const hx = DERAILLEUR_CONSTANTS.HANGER_X;
    const hy = DERAILLEUR_CONSTANTS.HANGER_Y;
    const lk = this.linkage(k);
    const c = Math.cos(lk.rot);
    const s = Math.sin(lk.rot);
    const [csx, csy] = RD.cableStop;
    const sx = hx + k * (csx * c - csy * s);
    const sy = hy + k * (csx * s + csy * c);
    // ferrule tip, where the exposed inner cable starts
    const fx = sx + 1.5 * k;
    const fy = sy - 3 * k;
    ctx.save();
    // direct-mount B-link from the hanger to the B pivot
    this.taperPath(RD.mountX, RD.mountY, 6, hx, hy, 7.5 * k, 1.5, 1.5);
    this.part(this.linear("blink", -20, 8, -20, 32, LINK_STOPS));
    this.bolt(RD.mountX, RD.mountY, 4, 0.2);
    if (this.detail) {
      this.drawHousing(sx, sy, k);
    }
    // B-knuckle (swung about the B pivot), B-bolt and screws under the links
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(lk.rot);
    ctx.scale(k, k);
    this.lw /= k;
    this.drawBKnuckle(k);
    this.lw *= k;
    ctx.restore();
    this.bolt(hx, hy, 5.2 * k, 0);
    // inner link: only a dark edge strip shows behind the outer link
    const la = Math.atan2(lk.p1y - lk.b1y, lk.p1x - lk.b1x);
    const off = 2.5 * k;
    const ox = -Math.sin(la) * off;
    const oy = Math.cos(la) * off;
    this.taperPath(
      lk.b1x + ox,
      lk.b1y + oy,
      (RD.linkB - 0.5) * k,
      lk.p1x + ox,
      lk.p1y + oy,
      (RD.linkP - 1) * k,
      0,
      2 * k,
    );
    this.part("#141518", "#000");
    // cage outer plate, then the P-knuckle casting (parallel to the B-knuckle)
    this.drawCageOuter(Rg, Rt, clutch);
    this.bolt(T.x, T.y, 3.6, drv.cagePhi);
    ctx.save();
    ctx.translate(G.x, G.y);
    ctx.rotate(lk.rot);
    ctx.scale(k, k);
    this.lw /= k;
    this.drawPKnuckle(clutch, lk.ex, lk.ey);
    if (clutch) {
      this.drawClutchLever(k, lk.ex, lk.ey);
    }
    this.lw *= k;
    ctx.restore();
    this.bolt(G.x, G.y, 3.4, drv.cagePhi);
    // outer link on top
    this.drawOuterLink(
      lk.b1x,
      lk.b1y,
      lk.p1x,
      lk.p1y,
      k,
      RD_LABEL[drv.rdPresetId] ?? "ULTEGRA",
      fx,
      fy,
    );
    ctx.restore();
  }

  /** Six spinning windows in a pulley web, so its rotation reads clearly */
  private pulleyWeb(x: number, y: number, R: number, angle: number): void {
    const ctx = this.ctx;
    const ro = 0.8 * R;
    const ri = 0.52 * R;
    const h = 15 * DEG;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.moveTo(ro * Math.cos(a - h), ro * Math.sin(a - h));
      ctx.arc(0, 0, ro, a - h, a + h);
      ctx.arc(0, 0, ri, a + h * 1.3, a - h * 1.3, true);
      ctx.closePath();
    }
    ctx.fillStyle = "#08080a";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.lineWidth = 0.35;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 0.88 * R, 0, TWO_PI);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.restore();
  }

  drawMechanics(): void {
    const ctx = this.ctx;
    const state = this.state;
    const drv = state.drv;
    this.updateLod();

    // 1. cassette
    this.drawStack(
      0,
      0,
      drv.cassette,
      drv.cogAngle,
      drv.rearIndex,
      drv.rearShift ? drv.rearShift.toIndex : null,
    );
    // 2. chainrings
    this.drawStack(
      state.cs,
      0,
      drv.chainrings,
      drv.crankAngle,
      drv.frontIndex,
      drv.frontShift ? drv.frontShift.toIndex : null,
    );
    // 3. frame hanger, under the chain
    this.drawHanger();

    if (!drv.path) {
      return;
    }

    const Rg = pitchRadius(drv.guideTeeth);
    const Rt = pitchRadius(drv.tensionTeeth);
    const wide = drv.rdPresetId === "1x";

    // 4. cage back plate
    ctx.save();
    ctx.translate(drv.G.x, drv.G.y);
    ctx.rotate(drv.cagePhi);
    this.cagePath(drv.cageLength, Rg, Rt, 2.5, wide);
    this.part("#1b1c1f", "#000");
    ctx.restore();

    // 5. pulleys
    this.cogsDrawer.drawCogsAt(
      drv.G.x,
      drv.G.y,
      new BikeGearingCogs(
        drv.guideTeeth,
        Rg,
        drv.guideAngle,
        toothAngle(drv.guideTeeth),
      ),
      PULLEY_STYLE,
    );
    this.cogsDrawer.drawCogsAt(
      drv.T.x,
      drv.T.y,
      new BikeGearingCogs(
        drv.tensionTeeth,
        Rt,
        drv.tensionAngle,
        toothAngle(drv.tensionTeeth),
      ),
      PULLEY_STYLE,
    );
    if (!state.debug) {
      this.pulleyWeb(drv.G.x, drv.G.y, Rg, drv.guideAngle);
      this.pulleyWeb(drv.T.x, drv.T.y, Rt, drv.tensionAngle);
    }
  }

  drawOverlay(): void {
    const ctx = this.ctx;
    const state = this.state;
    const drv = state.drv;
    const path = drv.path;
    if (!path) {
      return;
    }
    const Rg = pitchRadius(drv.guideTeeth);
    const Rt = pitchRadius(drv.tensionTeeth);

    this.updateLod();
    this.drawRd(Rg, Rt);

    if (!state.debug) {
      return;
    }

    ctx.save();
    ctx.lineWidth = 0.3;
    for (const seg of path.segs) {
      if (seg.kind === "line") {
        ctx.strokeStyle = "cyan";
        ctx.beginPath();
        ctx.moveTo(seg.p0.x, seg.p0.y);
        ctx.lineTo(seg.p1.x, seg.p1.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(seg.p0.x, seg.p0.y, 1, 0, TWO_PI);
        ctx.arc(seg.p1.x, seg.p1.y, 1, 0, TWO_PI);
        ctx.stroke();
      } else if (seg.kind === "poly") {
        ctx.strokeStyle = "cyan";
        ctx.beginPath();
        for (const pt of seg.pts) {
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      } else {
        const el = seg.el;
        ctx.strokeStyle = "magenta";
        ctx.beginPath();
        ctx.arc(
          el.c.x,
          el.c.y,
          el.R,
          seg.thIn,
          seg.thIn - el.sigma * seg.sweep,
          el.sigma === 1,
        );
        ctx.stroke();
      }
    }
    // cage stops
    ctx.strokeStyle = "#888";
    ctx.setLineDash([2, 2]);
    for (const deg of [
      DERAILLEUR_CONSTANTS.PHI_MIN_DEG,
      DERAILLEUR_CONSTANTS.PHI_MAX_DEG,
    ]) {
      ctx.beginPath();
      ctx.moveTo(drv.G.x, drv.G.y);
      ctx.lineTo(
        drv.G.x + drv.cageLength * Math.cos(deg * DEG),
        drv.G.y + drv.cageLength * Math.sin(deg * DEG),
      );
      ctx.stroke();
    }
    ctx.restore();
  }
}
