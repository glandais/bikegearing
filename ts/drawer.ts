import BikeGearingCogsDrawer from "./cogs_drawer.js";
import BikeGearingRivetsDrawer from "./rivet_drawer.js";
import BikeGearingWheelDrawer from "./wheel_drawer.js";
import { roundHuman, toDegreesHuman } from "./math.js";
import { TWO_PI } from "./constants.js";
import BikeGearingState from "./state.js";
import BikeGearingRivetsCalculator from "./rivet_calculator.js";
import BikeGearingInteractive from "./interactive.js";
import type { Ctx2D } from "./types.js";
import type { DrivetrainMode } from "./modes/drivetrain_mode.js";

export default class BikeGearingDrawer {
  canvas: HTMLCanvasElement;
  ctx: Ctx2D;
  state: BikeGearingState;
  rivetsCalculator: BikeGearingRivetsCalculator;
  interactive: BikeGearingInteractive;
  cogsDrawer: BikeGearingCogsDrawer;
  rivetsDrawer: BikeGearingRivetsDrawer;
  wheelDrawer: BikeGearingWheelDrawer;
  getMode: () => DrivetrainMode;

  constructor(
    canvas: HTMLCanvasElement,
    ctx: Ctx2D,
    state: BikeGearingState,
    rivetsCalculator: BikeGearingRivetsCalculator,
    interactive: BikeGearingInteractive,
    getMode: () => DrivetrainMode
  ) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.state = state;
    this.rivetsCalculator = rivetsCalculator;
    this.interactive = interactive;
    this.cogsDrawer = new BikeGearingCogsDrawer(ctx, state);
    this.rivetsDrawer = new BikeGearingRivetsDrawer(ctx, state, this);
    this.wheelDrawer = new BikeGearingWheelDrawer(ctx, state, this);
    this.getMode = getMode;
  }

  drawCircle(x: number, y: number, r: number, fill: boolean = false): void {
    const ctx = this.ctx;
    const debug = this.state.debug;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    if (fill && !debug) {
      ctx.fill();
    }
    ctx.stroke();
    ctx.closePath();
  }

  printStateValues(values: string[]): void {
    const ctx = this.ctx;

    ctx.save();
    ctx.font = "16px serif";
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    let maxWidth = 0;
    for (let i = 0; i < values.length; i++) {
      maxWidth = Math.max(maxWidth, ctx.measureText(values[i]).width);
    }
    const x = this.canvas.width - maxWidth - 10;
    ctx.fillRect(x, 4, maxWidth, 17 * values.length);
    ctx.fillStyle = "#000";
    for (let i = 0; i < values.length; i++) {
      if (values[i].startsWith("!")) {
        // warning line
        ctx.fillStyle = "#c00";
        ctx.fillText(values[i].substring(1), x, 20 + 17 * i);
        ctx.fillStyle = "#000";
      } else {
        ctx.fillText(values[i], x, 20 + 17 * i);
      }
    }
    ctx.restore();
  }

  getCommonValues(): string[] {
    const state = this.state;
    return [
      "Single-legged skid patches: " + state.skidPatchesSingleLegged,
      "Ambidextrous skid patches: " + state.skidPatchesAmbidextrous,
      "Speed (km/h): " + roundHuman(state.speedkmh, 1),
      "RPM: " + roundHuman(state.rpm, 1) + "rpm",
      "",
      "FPS: " + roundHuman(state.fps, 0),
    ];
  }

  getDebugValues(): string[] {
    const values = this.getCommonValues();
    const state = this.state;
    const debugValues = [
      "",
      "t: " + roundHuman(state.t, 5),
      "fa: " + toDegreesHuman(state.fa) + "\u00B0",
      "fcu: " + state.fcu,
      "fru: " + state.fru,
      "fcb: " + state.fcb,
      "frb: " + state.frb,
      "ra: " + toDegreesHuman(state.ra) + "\u00B0",
      "rcu: " + state.rcu,
      "rru: " + state.rru,
      "rcb: " + state.rcb,
      "rrb: " + state.rrb,
      "computeLog: " + state.computeLog,
      "Last draw: " + roundHuman(state.drawDuration, 2) + "ms",
      "cameraOffset.x: " + roundHuman(this.interactive.cameraOffset.x, 2),
      "cameraOffset.y: " + roundHuman(this.interactive.cameraOffset.y, 2),
      "cameraZoom: " + roundHuman(this.interactive.cameraZoom, 2),
      "worldWidth: " + roundHuman(this.interactive.worldWidth, 2),
    ];
    values.push(...debugValues);
    return values;
  }

  draw(): void {
    const ctx = this.ctx;
    const state = this.state;
    const debug = state.debug;
    const paused = state.paused;

    const start = performance.now();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (debug || paused) {
      ctx.fillStyle = "rgba(255,255,255,1.0)";
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.7)";
    }
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();

    ctx.save();
    ctx.font = "5px serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";

    ctx.lineWidth = 0.3;

    ctx.translate(
      this.interactive.cameraOffset.x,
      this.interactive.cameraOffset.y
    );
    ctx.scale(this.interactive.cameraZoom, this.interactive.cameraZoom);

    const mode = this.getMode();
    const rivets = mode.getRivets();
    let r1, r2;
    if (state.followRivet) {
      r1 = this.rivetsCalculator.getRivet(rivets, 0);
      r2 = this.rivetsCalculator.getRivet(rivets, 1);
      if (r1 && r2) {
        const rivetAngle = r1.getAngle(r2);
        ctx.rotate(Math.PI - rivetAngle);
        ctx.translate(-r1.x, -r1.y);
      }
    }

    if (state.doDrawWheel) {
      this.wheelDrawer.drawWheel(mode.wheelAngle());
    }
    mode.drawMechanics();
    if (rivets.length > 1) {
      this.rivetsDrawer.drawLinks(rivets);
    }
    mode.drawOverlay();

    if (state.followRivet) {
      if (r1) {
        ctx.beginPath();
        ctx.lineTo(r1.x - 5, r1.y);
        ctx.lineTo(r1.x + 5, r1.y);
        ctx.stroke();
        ctx.closePath();
        ctx.beginPath();
        ctx.lineTo(r1.x, r1.y + 5);
        ctx.lineTo(r1.x, r1.y - 5);
        ctx.stroke();
        ctx.closePath();
      }
    }

    ctx.restore();

    const hud =
      mode.getHudValues(debug) ??
      (debug ? this.getDebugValues() : this.getCommonValues());
    this.printStateValues(hud);
    state.drawDuration = performance.now() - start;
  }
}
