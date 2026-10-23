export const TWO_PI = 2 * Math.PI;
export const HALF_LINK = 25.4 / 2.0;

export const PHYSICS_CONSTANTS = {
  MAX_ITERATIONS: 50,
  ANGLE_STEP: 0.01,
  ANGLE_TOLERANCE: 0.00000001,
  COLLISION_TOLERANCE: 0.001,
  CATENARY_POINTS: 100,
  CATENARY_TOLERANCE: 0.0000001,
} as const;

export const DERAILLEUR_CONSTANTS = {
  /** mm, pitch circle -> tooth tip */
  TOOTH_TIP: 3.5,
  /** cage forward stop (screen angle, 90 = straight down, 0 = forward) */
  PHI_MIN_DEG: 10,
  /** cage rear stop (spring side) */
  PHI_MAX_DEG: 160,
  CAGE_SAMPLES: 32,
  CAGE_BISECT_ITER: 50,
  CAGE_TOLERANCE_MM: 1e-4,
  /** links of chain travel to complete a shift */
  SHIFT_TRAVEL_LINKS: 10,
  SNAP_SOFT_FACTOR: 0.25,
  WHEEL_CIRC_MM: 2100,
  WHEEL_DIAMETER_IN: 26.3,
  CROSS_CHAIN_DEG: 2.5,
  CHAINLINE_MM: 45,
  RING_SPACING_MM: 6.5,
  HANGER_X: -20,
  HANGER_Y: 22,
} as const;
