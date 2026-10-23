// Derailleur mode presets (teeth counts are ascending)

export const CHAINRING_PRESETS: Record<string, number[]> = {
  "50/34": [34, 50],
  "52/36": [36, 52],
  "53/39": [39, 53],
  "46/30": [30, 46],
  "1x40": [40],
  "1x32": [32],
};

export const CASSETTE_PRESETS: Record<string, number[]> = {
  "11-28 11s": [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28],
  "11-32 11s": [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32],
  "11-34 11s": [11, 13, 15, 17, 19, 21, 23, 25, 27, 30, 34],
  "11-42 11s": [11, 13, 15, 17, 19, 22, 25, 28, 32, 36, 42],
  "10-51 12s": [10, 12, 14, 16, 18, 21, 24, 28, 32, 36, 42, 51],
};

export interface RdPreset {
  label: string;
  /** mm, guide pulley axis -> tension pulley axis */
  cageLength: number;
  /** teeth, (big ring - small ring) + (big cog - small cog) */
  ratedCapacity: number;
  /** teeth */
  ratedMaxCog: number;
}

export const RD_PRESETS: Record<string, RdPreset> = {
  short: { label: "Short cage", cageLength: 55, ratedCapacity: 33, ratedMaxCog: 30 },
  medium: { label: "Medium cage", cageLength: 75, ratedCapacity: 39, ratedMaxCog: 34 },
  long: { label: "Long cage", cageLength: 90, ratedCapacity: 45, ratedMaxCog: 36 },
  "1x": { label: "1x clutch", cageLength: 100, ratedCapacity: 42, ratedMaxCog: 52 },
};

export interface DrivetrainPreset {
  id: string;
  label: string;
  rings: string;
  cassette: string;
  rd: string;
}

export const DRIVETRAIN_PRESETS: DrivetrainPreset[] = [
  {
    id: "road-2x11",
    label: "Road 2x11 50/34 · 11-32",
    rings: "50/34",
    cassette: "11-32 11s",
    rd: "medium",
  },
  {
    id: "road-53",
    label: "Road 53/39 · 11-28",
    rings: "53/39",
    cassette: "11-28 11s",
    rd: "short",
  },
  {
    id: "gravel-1x",
    label: "Gravel 1x 40 · 11-42",
    rings: "1x40",
    cassette: "11-42 11s",
    rd: "long",
  },
  {
    id: "mtb-1x12",
    label: "MTB 1x12 32 · 10-51",
    rings: "1x32",
    cassette: "10-51 12s",
    rd: "1x",
  },
];
