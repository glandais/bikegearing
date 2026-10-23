import { DERAILLEUR_CONSTANTS, HALF_LINK, TWO_PI } from "../constants.js";

/** Pitch radius (rivet circle) of a cog with n teeth, as in state.ts */
export function pitchRadius(n: number): number {
  return HALF_LINK / 2 / Math.sin(Math.PI / n);
}

/** Angle between two seats of a cog with n teeth */
export function toothAngle(n: number): number {
  return TWO_PI / n;
}

/**
 * Seat angle for an arbitrary pitch radius (used for lerped radii during a
 * shift). effToothAngle(pitchRadius(n)) === toothAngle(n)
 */
export function effToothAngle(R: number): number {
  return 2 * Math.asin(Math.min(1, HALF_LINK / (2 * R)));
}

export function gearInches(f: number, r: number): number {
  return (DERAILLEUR_CONSTANTS.WHEEL_DIAMETER_IN * f) / r;
}

/** Distance travelled per crank revolution (m) */
export function developmentM(f: number, r: number): number {
  return ((DERAILLEUR_CONSTANTS.WHEEL_CIRC_MM / 1000) * f) / r;
}

/** Derailleur capacity needed: front difference + rear difference */
export function requiredCapacity(rings: number[], cassette: number[]): number {
  const front = Math.max(...rings) - Math.min(...rings);
  const rear = Math.max(...cassette) - Math.min(...cassette);
  return front + rear;
}

/**
 * Recommended chain length (big-big wrap + 2 links, Shimano method).
 * Result is in half-inch links (12.7mm, same unit as state.cl), always even.
 */
export function recommendedChainLinks(cs: number, F: number, Rt: number): number {
  const Rf = pitchRadius(F);
  const Rr = pitchRadius(Rt);
  const a = Math.asin((Rf - Rr) / cs);
  const L =
    2 * Math.sqrt(cs * cs - (Rf - Rr) * (Rf - Rr)) +
    Rf * (Math.PI + 2 * a) +
    Rr * (Math.PI - 2 * a);
  return 2 * Math.ceil(L / (2 * HALF_LINK)) + 2;
}

function cogSpacing(nR: number): number {
  switch (nR) {
    case 8:
      return 4.8;
    case 9:
      return 4.34;
    case 10:
      return 3.95;
    case 11:
      return 3.74;
    case 12:
      return 3.5;
    default:
      return 4.0;
  }
}

/**
 * Lateral chain angle (degrees) for ring fi (0 = smallest, inner) and
 * cog ri (0 = smallest, outer)
 */
export function chainlineDeg(
  fi: number,
  nF: number,
  ri: number,
  nR: number,
  cs: number
): number {
  const xf =
    DERAILLEUR_CONSTANTS.CHAINLINE_MM +
    (fi - (nF - 1) / 2) * DERAILLEUR_CONSTANTS.RING_SPACING_MM;
  const xr = DERAILLEUR_CONSTANTS.CHAINLINE_MM + ((nR - 1) / 2 - ri) * cogSpacing(nR);
  return (Math.atan(Math.abs(xf - xr) / cs) * 180) / Math.PI;
}

export function isCrossChain(
  fi: number,
  nF: number,
  ri: number,
  nR: number,
  cs: number
): boolean {
  return nF > 1 && chainlineDeg(fi, nF, ri, nR, cs) > DERAILLEUR_CONSTANTS.CROSS_CHAIN_DEG;
}
