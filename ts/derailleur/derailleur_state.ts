import { BikeGearingPoint } from "../math.js";
import type { CageStatus } from "../types.js";
import type { ChainPath } from "./chain_path.js";
import { recommendedChainLinks } from "./gearing.js";
import {
  CASSETTE_PRESETS,
  CHAINRING_PRESETS,
  DRIVETRAIN_PRESETS,
  RD_PRESETS,
} from "./presets.js";

export interface ShiftState {
  /** effective pitch radius when the shift started */
  fromR: number;
  /** target index in chainrings / cassette */
  toIndex: number;
  /** 0 -> 1 */
  progress: number;
}

export const DEFAULT_DRIVETRAIN_PRESET = "road-2x11";

export default class DerailleurState {
  // Configuration
  /** chainring teeth, ascending */
  chainrings: number[] = [34, 50];
  /** cassette teeth, ascending */
  cassette: number[] = [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32];
  /** chain length in half-inch links (same unit as state.cl), always even */
  chainLinks: number = 108;
  /** mm, guide pulley axis -> tension pulley axis */
  cageLength: number = 75;
  /** mm, tooth tip to tooth tip between active cog and guide pulley */
  bGap: number = 6;
  /** direction of the guide pulley from the rear axle (screen degrees) */
  guideAngleDeg: number = 100;
  guideTeeth: number = 11;
  tensionTeeth: number = 11;
  rdPresetId: string = "medium";
  ratedCapacity: number = 39;
  ratedMaxCog: number = 34;
  ringsPresetId: string = "50/34";
  cassettePresetId: string = "11-32 11s";
  drivetrainPresetId: string = DEFAULT_DRIVETRAIN_PRESET;

  // Gear
  /** 0 = smallest ring */
  frontIndex: number = 1;
  /** 0 = smallest cog (hardest) */
  rearIndex: number = 5;
  frontShift: ShiftState | null = null;
  rearShift: ShiftState | null = null;
  /** soft ring re-seating after a front shift */
  snapSoft: boolean = false;

  // Kinematics
  crankAngle: number = -Math.PI / 2;
  cogAngle: number = 0;
  guideAngle: number = 0;
  tensionAngle: number = 0;
  wheelAngle: number = 0;
  /** mm, position of rivet 0 along the chain path */
  chainPhase: number = 0;

  // Solution
  cagePhi: number = Math.PI / 2;
  cageStatus: CageStatus = "ok";
  /** mm, chain length - path length (negative when chain is too short) */
  slackMm: number = 0;
  pathLength: number = 0;
  path: ChainPath | null = null;
  rivets: BikeGearingPoint[] = [];
  /** guide pulley center */
  G: BikeGearingPoint = new BikeGearingPoint(0, 0);
  /** tension pulley center */
  T: BikeGearingPoint = new BikeGearingPoint(0, 0);

  get frontTeeth(): number {
    return this.chainrings[this.frontIndex];
  }

  get rearTeeth(): number {
    return this.cassette[this.rearIndex];
  }

  reset(cs: number): void {
    this.applyDrivetrainPreset(DEFAULT_DRIVETRAIN_PRESET);
    this.frontIndex = this.chainrings.length - 1;
    this.rearIndex = Math.floor(this.cassette.length / 2);
    this.bGap = 6;
    this.guideAngleDeg = 100;
    this.guideTeeth = 11;
    this.tensionTeeth = 11;
    this.chainLinks = this.recommendedChainLinks(cs);
    this.resetKinematics();
  }

  resetKinematics(): void {
    this.crankAngle = -Math.PI / 2;
    this.cogAngle = 0;
    this.guideAngle = 0;
    this.tensionAngle = 0;
    this.wheelAngle = 0;
    this.chainPhase = 0;
    this.frontShift = null;
    this.rearShift = null;
    this.snapSoft = false;
    this.cagePhi = Math.PI / 2;
    this.rivets = [];
    this.path = null;
  }

  recommendedChainLinks(cs: number): number {
    return recommendedChainLinks(
      cs,
      Math.max(...this.chainrings),
      Math.max(...this.cassette)
    );
  }

  clampIndices(): void {
    this.frontIndex = Math.max(
      0,
      Math.min(this.chainrings.length - 1, this.frontIndex)
    );
    this.rearIndex = Math.max(0, Math.min(this.cassette.length - 1, this.rearIndex));
    this.frontShift = null;
    this.rearShift = null;
  }

  applyDrivetrainPreset(id: string): void {
    const preset = DRIVETRAIN_PRESETS.find((p) => p.id === id);
    if (!preset) {
      return;
    }
    this.applyRings(preset.rings);
    this.applyCassette(preset.cassette);
    this.applyRd(preset.rd);
    this.drivetrainPresetId = id;
  }

  applyRings(id: string): void {
    const rings = CHAINRING_PRESETS[id];
    if (!rings) {
      return;
    }
    this.chainrings = [...rings].sort((a, b) => a - b);
    this.ringsPresetId = id;
    this.drivetrainPresetId = "custom";
    this.clampIndices();
  }

  applyCassette(id: string): void {
    const cassette = CASSETTE_PRESETS[id];
    if (!cassette) {
      return;
    }
    this.cassette = [...cassette].sort((a, b) => a - b);
    this.cassettePresetId = id;
    this.drivetrainPresetId = "custom";
    this.clampIndices();
  }

  applyRd(id: string): void {
    const rd = RD_PRESETS[id];
    if (!rd) {
      return;
    }
    this.cageLength = rd.cageLength;
    this.ratedCapacity = rd.ratedCapacity;
    this.ratedMaxCog = rd.ratedMaxCog;
    this.rdPresetId = id;
    this.drivetrainPresetId = "custom";
    this.clampIndices();
  }
}
