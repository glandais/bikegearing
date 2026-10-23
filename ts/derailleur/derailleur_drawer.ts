import { DERAILLEUR_CONSTANTS, TWO_PI } from "../constants.js";
import BikeGearingCogsDrawer, { BikeGearingCogs } from "../cogs_drawer.js";
import type { CogsStyle } from "../cogs_drawer.js";
import { BikeGearingPoint } from "../math.js";
import BikeGearingState from "../state.js";
import type { CameraOffset, Ctx2D } from "../types.js";
import { pitchRadius, toothAngle } from "./gearing.js";

// Forward reference for BikeGearingDrawer to avoid circular dependency
export interface DrawerHelpers {
  drawCircle(x: number, y: number, r: number, fill?: boolean): void;
  interactive: {
    cameraOffset: CameraOffset;
    cameraZoom: number;
    worldWidth: number;
  };
}

const INACTIVE_STYLE: CogsStyle = { fill: null, stroke: "#bbb", label: false };
const SOURCE_STYLE: CogsStyle = { fill: "#eee", label: false };
const PULLEY_STYLE: CogsStyle = { fill: "#444", label: false };
const DEG = Math.PI / 180;

export default class DerailleurDrawer {
  state: BikeGearingState;
  ctx: Ctx2D;
  cogsDrawer: BikeGearingCogsDrawer;
  helpers: DrawerHelpers;

  constructor(
    state: BikeGearingState,
    ctx: Ctx2D,
    cogsDrawer: BikeGearingCogsDrawer,
    helpers: DrawerHelpers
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
    target: number | null
  ): void {
    const active = target ?? index;
    for (let i = teeth.length - 1; i >= 0; i--) {
      if (i === active) {
        continue;
      }
      const n = teeth[i];
      const style = target !== null && i === index ? SOURCE_STYLE : INACTIVE_STYLE;
      this.cogsDrawer.drawCogsAt(
        x,
        y,
        new BikeGearingCogs(n, pitchRadius(n), angle, toothAngle(n)),
        style
      );
    }
    // active cog on top
    const n = teeth[active];
    this.cogsDrawer.drawCogsAt(
      x,
      y,
      new BikeGearingCogs(n, pitchRadius(n), angle, toothAngle(n))
    );
  }

  /** Closed capsule around G (radius rg) and T (radius rt) */
  capsulePath(G: BikeGearingPoint, rg: number, T: BikeGearingPoint, rt: number): void {
    const ctx = this.ctx;
    const D = G.dist(T);
    const a = Math.atan2(T.y - G.y, T.x - G.x);
    const beta = D > Math.abs(rg - rt) ? Math.acos((rg - rt) / D) : Math.PI / 2;
    ctx.beginPath();
    ctx.arc(G.x, G.y, rg, a + beta, a + TWO_PI - beta);
    ctx.arc(T.x, T.y, rt, a - beta, a + beta);
    ctx.closePath();
  }

  drawBody(): void {
    const ctx = this.ctx;
    const drv = this.state.drv;
    const H = new BikeGearingPoint(
      DERAILLEUR_CONSTANTS.HANGER_X,
      DERAILLEUR_CONSTANTS.HANGER_Y
    );
    const G = drv.G;
    const d = H.dist(G);
    ctx.save();
    ctx.lineWidth = 0.5;
    if (d > 1e-6) {
      const nx = -(G.y - H.y) / d;
      const ny = (G.x - H.x) / d;
      ctx.fillStyle = "#999";
      ctx.strokeStyle = "#555";
      ctx.beginPath();
      ctx.moveTo(H.x + 5 * nx, H.y + 5 * ny);
      ctx.lineTo(G.x + 5 * nx, G.y + 5 * ny);
      ctx.lineTo(G.x - 5 * nx, G.y - 5 * ny);
      ctx.lineTo(H.x - 5 * nx, H.y - 5 * ny);
      ctx.closePath();
      if (!this.state.debug) {
        ctx.fill();
      }
      ctx.stroke();
    }
    ctx.fillStyle = "#777";
    ctx.strokeStyle = "#333";
    this.helpers.drawCircle(H.x, H.y, 5, true);
    ctx.restore();
  }

  drawMechanics(): void {
    const ctx = this.ctx;
    const state = this.state;
    const drv = state.drv;

    // 1. cassette
    this.drawStack(
      0,
      0,
      drv.cassette,
      drv.cogAngle,
      drv.rearIndex,
      drv.rearShift ? drv.rearShift.toIndex : null
    );
    // 2. chainrings
    this.drawStack(
      state.cs,
      0,
      drv.chainrings,
      drv.crankAngle,
      drv.frontIndex,
      drv.frontShift ? drv.frontShift.toIndex : null
    );

    if (!drv.path) {
      return;
    }

    // 3. derailleur body
    this.drawBody();

    const Rg = pitchRadius(drv.guideTeeth);
    const Rt = pitchRadius(drv.tensionTeeth);

    // 4. cage back plate
    ctx.save();
    ctx.fillStyle = "rgba(60,60,60,0.35)";
    ctx.strokeStyle = "#555";
    this.capsulePath(drv.G, Rg + 5, drv.T, Rt + 5);
    if (!state.debug) {
      ctx.fill();
    }
    ctx.stroke();
    ctx.restore();

    // 5. pulleys
    this.cogsDrawer.drawCogsAt(
      drv.G.x,
      drv.G.y,
      new BikeGearingCogs(drv.guideTeeth, Rg, drv.guideAngle, toothAngle(drv.guideTeeth)),
      PULLEY_STYLE
    );
    this.cogsDrawer.drawCogsAt(
      drv.T.x,
      drv.T.y,
      new BikeGearingCogs(
        drv.tensionTeeth,
        Rt,
        drv.tensionAngle,
        toothAngle(drv.tensionTeeth)
      ),
      PULLEY_STYLE
    );
    ctx.save();
    ctx.fillStyle = "#aaa";
    ctx.strokeStyle = "#000";
    this.helpers.drawCircle(drv.G.x, drv.G.y, 3, true);
    this.helpers.drawCircle(drv.T.x, drv.T.y, 3, true);
    ctx.restore();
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

    // cage front plate (outline only, the chain stays visible)
    ctx.save();
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 0.6;
    this.capsulePath(drv.G, Rg + 5, drv.T, Rt + 5);
    ctx.stroke();
    ctx.restore();

    if (drv.cageStatus === "chainTooShort") {
      ctx.save();
      ctx.strokeStyle = "#c00";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(drv.G.x, drv.G.y);
      ctx.lineTo(drv.T.x, drv.T.y);
      ctx.stroke();
      ctx.restore();
    }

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
          el.sigma === 1
        );
        ctx.stroke();
      }
    }
    // cage stops
    ctx.strokeStyle = "#888";
    ctx.setLineDash([2, 2]);
    for (const deg of [DERAILLEUR_CONSTANTS.PHI_MIN_DEG, DERAILLEUR_CONSTANTS.PHI_MAX_DEG]) {
      ctx.beginPath();
      ctx.moveTo(drv.G.x, drv.G.y);
      ctx.lineTo(
        drv.G.x + drv.cageLength * Math.cos(deg * DEG),
        drv.G.y + drv.cageLength * Math.sin(deg * DEG)
      );
      ctx.stroke();
    }
    ctx.restore();
  }
}
