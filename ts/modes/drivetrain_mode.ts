import { BikeGearingPoint } from "../math.js";
import type { ModeId } from "../types.js";

/**
 * Drivetrain mode strategy: the main loop and the drawer delegate the
 * physics, the rivets and the mechanics rendering to the active mode.
 */
export interface DrivetrainMode {
  readonly id: ModeId;
  /** re-seat the chain */
  reset(): void;
  compute(dtchrono: number): void;
  /** recompute after a parameter change, without time advance */
  compute0(): void;
  getRivets(): BikeGearingPoint[];
  wheelAngle(): number;
  /** cogs, chainrings, derailleur (below the chain) */
  drawMechanics(): void;
  /** drawn above the chain */
  drawOverlay(): void;
  /** HUD lines, null to use the drawer's default lines */
  getHudValues(debug: boolean): string[] | null;
}
