import BikeGearingInteractive from "./interactive.js";
import BikeGearingRivetsCalculator from "./rivet_calculator.js";
import BikeGearingComputer from "./computer.js";
import BikeGearingDrawer from "./drawer.js";
import BikeGearingState from "./state.js";
import type { Ctx2D, GearInfo, ModeId } from "./types.js";
import type { DrivetrainMode } from "./modes/drivetrain_mode.js";
import FixedGearMode from "./modes/fixed_gear_mode.js";
import DerailleurMode from "./modes/derailleur_mode.js";
import type { ShiftSide } from "./derailleur/derailleur_computer.js";

export default class BikeGearingMain {
  canvas: HTMLCanvasElement;
  interactive: BikeGearingInteractive;
  state: BikeGearingState;
  computer: BikeGearingComputer;
  rivetsCalculator: BikeGearingRivetsCalculator;
  drawer: BikeGearingDrawer;
  modes: { fixed: FixedGearMode; derailleur: DerailleurMode };
  active: DrivetrainMode;
  onReset: () => void;
  previousChrono: number = 0;

  constructor(state: BikeGearingState, canvasId: string, onReset: () => void) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      throw new Error(`Canvas element with id '${canvasId}' not found`);
    }
    this.canvas = canvas;

    const ctx = this.canvas.getContext("2d") as Ctx2D | null;
    if (!ctx) {
      throw new Error("Failed to get 2D rendering context");
    }

    this.interactive = new BikeGearingInteractive(this.canvas, this);
    this.interactive.initInteractive();

    this.state = state;

    const rivetsCalculator = new BikeGearingRivetsCalculator(this.state);
    this.rivetsCalculator = rivetsCalculator;

    this.computer = new BikeGearingComputer(this.state, rivetsCalculator);
    this.drawer = new BikeGearingDrawer(
      this.canvas,
      ctx,
      this.state,
      rivetsCalculator,
      this.interactive,
      () => this.active
    );

    this.modes = {
      fixed: new FixedGearMode(
        this.state,
        this.computer,
        rivetsCalculator,
        this.drawer.cogsDrawer
      ),
      derailleur: new DerailleurMode(
        this.state,
        ctx,
        this.drawer.cogsDrawer,
        this.drawer
      ),
    };
    this.active = this.modes[this.state.mode];

    this.onReset = onReset;
  }

  start(): void {
    this.previousChrono = 0;
    document.body.dataset.mode = this.state.mode;
    this.resetState();
    requestAnimationFrame((chrono) => this.frame(chrono));
  }

  frame(chrono: number): void {
    if (this.previousChrono === undefined) {
      this.previousChrono = chrono;
    }
    if (!this.state.paused) {
      let dchrono = Math.max(1, chrono - this.previousChrono);
      this.state.fps = 1000 / dchrono;
      if (dchrono > 100) {
        dchrono = 16;
      }
      try {
        this.active.compute(dchrono);
      } catch (e) {
        console.error("Physics computation error:", e);
        this.active.reset();
        this.state.paused = true;
      }
      this.drawer.draw();
    } else {
      this.state.fps = 0;
    }
    this.previousChrono = chrono;
    requestAnimationFrame((chrono) => this.frame(chrono));
  }

  resetState(): void {
    this.state.reset();
    this.reset();
  }

  resetComputer(): void {
    this.active.reset();
  }

  reset(): void {
    this.resetComputer();
    this.onReset();
    this.interactive.reset();
  }

  drawIfPaused(): void {
    if (this.state.paused) {
      this.drawer.draw();
    }
  }

  compute0(): void {
    this.active.compute0();
    this.drawer.draw();
  }

  setMode(id: ModeId): void {
    if (this.state.mode === id) {
      return;
    }
    this.state.mode = id;
    this.active = this.modes[id];
    document.body.dataset.mode = id;
    this.resetComputer();
    this.interactive.reset();
    this.onReset();
    this.drawer.draw();
  }

  shift(side: ShiftSide, dir: number): void {
    if (this.state.mode !== "derailleur") {
      return;
    }
    this.modes.derailleur.shift(side, dir);
    this.compute0();
    this.onReset();
  }

  gearTable(): GearInfo[][] {
    return this.modes.derailleur.gearTable();
  }

  shiftTo(fi: number, ri: number): void {
    if (this.state.mode !== "derailleur") {
      return;
    }
    this.modes.derailleur.shiftTo(fi, ri);
    this.compute0();
    this.onReset();
  }
}
