import BikeGearingCogsDrawer from "../cogs_drawer.js";
import BikeGearingComputer from "../computer.js";
import { BikeGearingPoint } from "../math.js";
import BikeGearingRivetsCalculator from "../rivet_calculator.js";
import BikeGearingState from "../state.js";
import type { DrivetrainMode } from "./drivetrain_mode.js";

/** Fixed gear / single speed: wraps the existing constraint solver */
export default class FixedGearMode implements DrivetrainMode {
  readonly id = "fixed" as const;
  state: BikeGearingState;
  computer: BikeGearingComputer;
  rivetsCalculator: BikeGearingRivetsCalculator;
  cogsDrawer: BikeGearingCogsDrawer;

  constructor(
    state: BikeGearingState,
    computer: BikeGearingComputer,
    rivetsCalculator: BikeGearingRivetsCalculator,
    cogsDrawer: BikeGearingCogsDrawer
  ) {
    this.state = state;
    this.computer = computer;
    this.rivetsCalculator = rivetsCalculator;
    this.cogsDrawer = cogsDrawer;
  }

  reset(): void {
    this.computer.reset();
    this.computer.compute(0);
  }

  compute(dtchrono: number): void {
    this.computer.compute(dtchrono);
  }

  compute0(): void {
    this.computer.moduloState();
    this.computer.compute(0);
  }

  getRivets(): BikeGearingPoint[] {
    return this.rivetsCalculator.getRivets();
  }

  wheelAngle(): number {
    return this.state.ra;
  }

  drawMechanics(): void {
    this.cogsDrawer.drawCogs();
  }

  drawOverlay(): void {
    // nothing
  }

  getHudValues(): string[] | null {
    return null;
  }
}
