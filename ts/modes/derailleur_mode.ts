import BikeGearingCogsDrawer from "../cogs_drawer.js";
import { DERAILLEUR_CONSTANTS } from "../constants.js";
import DerailleurComputer from "../derailleur/derailleur_computer.js";
import type { ShiftSide } from "../derailleur/derailleur_computer.js";
import DerailleurDrawer from "../derailleur/derailleur_drawer.js";
import type { DrawerHelpers } from "../derailleur/derailleur_drawer.js";
import DerailleurGeometry from "../derailleur/derailleur_geometry.js";
import {
  developmentM,
  gearInches,
  isCrossChain,
} from "../derailleur/gearing.js";
import { BikeGearingPoint, roundHuman, toDegreesHuman } from "../math.js";
import BikeGearingState from "../state.js";
import type { Ctx2D, GearInfo } from "../types.js";
import type { DrivetrainMode } from "./drivetrain_mode.js";

/** Derailleur mode: cassette, chainrings, rear derailleur cage */
export default class DerailleurMode implements DrivetrainMode {
  readonly id = "derailleur" as const;
  state: BikeGearingState;
  geometry: DerailleurGeometry;
  computer: DerailleurComputer;
  drawer: DerailleurDrawer;
  helpers: DrawerHelpers;

  constructor(
    state: BikeGearingState,
    ctx: Ctx2D,
    cogsDrawer: BikeGearingCogsDrawer,
    helpers: DrawerHelpers
  ) {
    this.state = state;
    this.helpers = helpers;
    this.geometry = new DerailleurGeometry(state);
    this.computer = new DerailleurComputer(state, this.geometry);
    this.drawer = new DerailleurDrawer(state, ctx, cogsDrawer, helpers);
  }

  reset(): void {
    this.computer.reset();
  }

  compute(dtchrono: number): void {
    this.computer.compute(dtchrono);
  }

  compute0(): void {
    this.computer.compute(0);
  }

  getRivets(): BikeGearingPoint[] {
    return this.state.drv.rivets;
  }

  wheelAngle(): number {
    return this.state.drv.wheelAngle;
  }

  drawMechanics(): void {
    this.drawer.drawMechanics();
  }

  drawOverlay(): void {
    this.drawer.drawOverlay();
  }

  shift(side: ShiftSide, dir: number): void {
    this.computer.shift(side, dir);
  }

  shiftTo(fi: number, ri: number): void {
    this.computer.shiftTo(fi, ri);
  }

  /** Rows: chainrings (index fi), columns: cassette (index ri) */
  gearTable(): GearInfo[][] {
    const state = this.state;
    const drv = state.drv;
    const nF = drv.chainrings.length;
    const nR = drv.cassette.length;
    return drv.chainrings.map((front, fi) =>
      drv.cassette.map((rear, ri) => ({
        front,
        rear,
        ratio: front / rear,
        gearInches: gearInches(front, rear),
        developmentM: developmentM(front, rear),
        crossChain: isCrossChain(fi, nF, ri, nR, state.cs),
        status: this.geometry.gearStatus(
          fi,
          ri,
          drv.chainLinks,
          state.halfLinkChain
        ),
      }))
    );
  }

  /** Cage use, 0% at the forward stop, 100% at the rear stop */
  cagePercent(): number {
    const min = DERAILLEUR_CONSTANTS.PHI_MIN_DEG;
    const max = DERAILLEUR_CONSTANTS.PHI_MAX_DEG;
    return (100 * ((this.state.drv.cagePhi * 180) / Math.PI - min)) / (max - min);
  }

  getHudValues(debug: boolean): string[] {
    const state = this.state;
    const drv = state.drv;
    const f = drv.frontTeeth;
    const r = drv.rearTeeth;
    const freewheeling =
      state.rpm < 0 || (state.rpm === 0 && state.rotationSpeed <= 0);
    const values = [
      "Gear: " +
        f +
        " × " +
        r +
        " (F " +
        (drv.frontIndex + 1) +
        "/" +
        drv.chainrings.length +
        " · R " +
        (drv.rearIndex + 1) +
        "/" +
        drv.cassette.length +
        ")",
      "Ratio: " +
        roundHuman(f / r, 2).toFixed(2) +
        "  Gear inches: " +
        roundHuman(gearInches(f, r), 1).toFixed(1),
      "Development: " + roundHuman(developmentM(f, r), 2).toFixed(2) + " m",
      "Speed (km/h): " + roundHuman(state.speedkmh, 1),
      "RPM: " + roundHuman(state.rpm, 1) + "rpm" + (freewheeling ? " Freewheeling" : ""),
      "Chain: " +
        drv.chainLinks +
        " links (rec. " +
        drv.recommendedChainLinks(state.cs) +
        ")",
      "Cage: " + Math.round(this.cagePercent()) + "%",
    ];
    if (drv.cageStatus === "chainTooShort") {
      values.push("!Chain too short for this gear");
    } else if (drv.cageStatus === "chainTooLong") {
      values.push("!Chain too long – slack");
    } else if (drv.cageStatus === "invalid") {
      values.push("!Invalid derailleur geometry");
    }
    if (
      isCrossChain(
        drv.frontIndex,
        drv.chainrings.length,
        drv.rearIndex,
        drv.cassette.length,
        state.cs
      )
    ) {
      values.push("!Cross-chain");
    }
    values.push("", "FPS: " + roundHuman(state.fps, 0));

    if (debug) {
      const interactive = this.helpers.interactive;
      values.push(
        "",
        "t: " + roundHuman(state.t, 5),
        "phi: " + toDegreesHuman(drv.cagePhi) + "°",
        "pathLength: " + roundHuman(drv.pathLength, 3),
        "slackMm: " + roundHuman(drv.slackMm, 3),
        "chainPhase: " + roundHuman(drv.chainPhase, 3),
        "crank: " + toDegreesHuman(drv.crankAngle) + "°",
        "cog: " + toDegreesHuman(drv.cogAngle) + "°",
        "guide: " + toDegreesHuman(drv.guideAngle) + "°",
        "tension: " + toDegreesHuman(drv.tensionAngle) + "°",
        "front shift: " +
          (drv.frontShift ? roundHuman(drv.frontShift.progress, 2) : "-"),
        "rear shift: " +
          (drv.rearShift ? roundHuman(drv.rearShift.progress, 2) : "-"),
        "computeLog: " + state.computeLog,
        "Last draw: " + roundHuman(state.drawDuration, 2) + "ms",
        "cameraOffset.x: " + roundHuman(interactive.cameraOffset.x, 2),
        "cameraOffset.y: " + roundHuman(interactive.cameraOffset.y, 2),
        "cameraZoom: " + roundHuman(interactive.cameraZoom, 2),
        "worldWidth: " + roundHuman(interactive.worldWidth, 2)
      );
    }
    return values;
  }
}
