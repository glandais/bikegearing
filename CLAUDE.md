# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A bicycle gear and chain simulation web application that visualizes chain movement through different gear configurations. Built with TypeScript and HTML5 Canvas, it simulates realistic chain physics including catenary curves for the slack chain portion.

Two drivetrain modes are available (sidebar "Mode" select, stored in `state.mode`): **fixed gear** (single chainring/sprocket, constraint solver, catenary slack) and **derailleur** (chainrings + cassette + rear derailleur cage, kinematic belt model, gear shifting).

## Architecture

### Core Components

- **initBikeGearing** (`ts/init.ts`): Application entry point, initializes State → Main → UI in correct dependency order
- **BikeGearingMain** (`ts/main.ts`): Main application controller, manages animation loop and coordinates between components
- **BikeGearingState** (`ts/state.ts`): Central state management for all simulation parameters (gear teeth, chain length, angles, skid patches)
- **BikeGearingComputer** (`ts/computer.ts`): Physics calculations for chain movement and gear rotation using iterative constraint satisfaction
- **BikeGearingRivetsCalculator** (`ts/rivet_calculator.ts`): Calculates individual chain rivet positions based on gear engagement
- **BikeGearingDrawer** (`ts/drawer.ts`): Canvas rendering orchestrator for the entire simulation
- **BikeGearingInteractive** (`ts/interactive.ts`): Mouse/touch interaction handling for pan, zoom, and pinch gestures
- **BikeGearingUi** (`ts/ui.ts` + `ts/ui_input.ts`): UI controls and parameter inputs with value converters (range, checkbox, select), derailleur shift buttons, keyboard shortcuts, gear table and warnings
- **DrivetrainMode** (`ts/modes/drivetrain_mode.ts`): strategy interface (reset, compute, compute0, getRivets, wheelAngle, drawMechanics, drawOverlay, getHudValues). `BikeGearingMain` holds both modes and delegates to `active`; the drawer gets the active mode through a `getMode()` callback
- **FixedGearMode** (`ts/modes/fixed_gear_mode.ts`): wraps the existing BikeGearingComputer, BikeGearingRivetsCalculator and cogs drawer, unchanged behaviour (HUD returns null so the drawer keeps its own lines)
- **DerailleurMode** (`ts/modes/derailleur_mode.ts`): composes DerailleurGeometry, DerailleurComputer and DerailleurDrawer; exposes shift / shiftTo / gearTable and the derailleur HUD (lines starting with "!" are drawn in red)

### Foundation Modules

- **types.ts**: TypeScript interfaces for all data structures (FinderInputs, ValidCog, ChainringCombo, etc.)
- **constants.ts**: Physics constants (HALF_LINK = 12.7mm, MAX_ITERATIONS, tolerances)
- **math.ts**: Geometry utilities (BikeGearingPoint, BikeGearingCircle, angle conversions, GCD for skid patches)

### Specialized Drawing Modules

- **cogs_drawer.ts**: Renders chainring and sprocket teeth using Bézier curves
- **rivet_drawer.ts**: Renders individual chain rivets with stretch visualization (color-coded tension)
- **wheel_drawer.ts**: Renders the rear wheel with spokes, hub, and brake zone
- **catenary.ts**: Implements catenary curve calculations using Newton-Raphson method

### Chainring Finder

- **ratio_finder.ts**: Algorithm to find optimal chainring/chain/cog combinations. Uses quadratic formula to calculate required chainstay distance. Multi-factor scoring system with weighted components.
- **ratio_finder_ui.ts**: Modal dialog UI for the finder. Supports parameter ranges, half-link chains, chain wear tolerance, and multiple chainring selection. Results are expandable rows; clicking a cog applies the configuration to the main simulation.

### Derailleur mode (`ts/derailleur/`)

- **derailleur_state.ts**: `state.drv` (DerailleurState): config (chainrings, cassette, chainLinks, cageLength, bGap, guideAngleDeg, pulley teeth, rated capacity / max cog, preset ids), gear (frontIndex, rearIndex, frontShift / rearShift lerps), kinematics (crankAngle, cogAngle, guideAngle, tensionAngle, wheelAngle, chainPhase) and the last solution (cagePhi, cageStatus, slackMm, path, rivets, G, T)
- **presets.ts**: chainring, cassette, rear derailleur and drivetrain presets (default "road-2x11": 50/34, 11-32 11s, medium cage)
- **gearing.ts**: pitch radius / tooth angle, ratios, gear inches, development, required capacity, recommended chain length (big-big wrap + 2 links, in half-inch links), chainline angle and cross-chain test
- **chain_path.ts**: signed-radius belt tangents (`beltTangentInto`, no allocation), line / arc / polyline segments, polygon-length arcs (`len = sweep / da * pitch`), `ChainPath.pointAt(u)` and `arcRange(name)`
- **derailleur_geometry.ts**: guide pulley at a constant B-gap from the active cog along `guideAngleDeg`, cage pivot coaxial with the guide, tension pulley at `G + cageLength * dir(phi)`; analytic `pathLength(phi)`, `solveCage` (sample + bisection) and `gearStatus`
- **derailleur_computer.ts**: chainPhase kinematics driven by the crank, ring seat snap, seat-angle derivation for cog and pulleys (prediction + half-tooth correction, no aliasing at high speed), freehub (wheel driven only forward), shift lerp of the effective radius over `SHIFT_TRAVEL_LINKS` links of chain travel. Never throws
- **derailleur_drawer.ts**: cassette and chainring stacks (inactive cogs outlined), hanger + parallelogram, cage plates, pulleys; debug overlay with tangent spans (cyan), arcs (magenta) and cage stop rays

### Key Physics Concepts

- Chain is modeled as discrete rivets connected by links (12.7mm pitch)
- The bottom chain portion (slack) follows a catenary curve equation: `y = a * cosh((x - b) / a) + c`
- Gear teeth engagement calculated via iterative constraint satisfaction (max 50 iterations)
- Chain wear simulation affects link length (up to 2% elongation)
- Four constraints applied per iteration: chain tension up/down, front/rear cog rivet positioning

Derailleur mode (kinematic belt model, no constraint solver):

- Rear axle at O=(0,0), bottom bracket at (cs,0), canvas y down, increasing angle = clockwise. Seats of an element of angle `a` are at `a - i * da`
- The chain is a closed taut loop around 4 toothed elements, in path order (u increasing): ring exit (top) → top span → cog (rear side, top → bottom) → guide pulley (concave, chain on its front side) → tension pulley (rear / bottom side) → bottom span → ring (front side) — a reverse S
- Orientation sigma: ring +1, cog +1, guide -1, tension +1 (signed radius `rho = sigma * R`). On an arc the angle decreases with u for sigma = +1 and increases for sigma = -1. Chain material moves toward decreasing u when rpm > 0
- Cage solve: the spring swings the cage rearward (phi up) until the chain is taut, so the cage angle is the LARGEST phi in [PHI_MIN, PHI_MAX] with `L(phi) <= N * pitch`
- Chain too long (`L(PHI_MAX) < N * pitch`): cage at its rear stop and the bottom span is replaced by a catenary carrying the slack
- Chain too short (no phi fits): cage at its forward stop, rivets spread over the longer path (links drawn stretched / red)
- Rivets are placed from a single scalar `chainPhase`, advanced by `-(dCrank / da) * pitch` and snapped so the ring rivets sit in the ring seats; cog / pulley angles are derived from the rivets sitting on them

## Development Commands

```bash
# Install dependencies
npm install

# Start development server with hot reload
npm run dev

# Type check without emitting
npm run typecheck

# Build for production
npm run build

# Preview production build
npm run preview
```

## Code Style

- 2 spaces indentation (configured in .prettierrc)
- TypeScript with strict type checking
- ES6 modules with explicit imports/exports
- No external runtime dependencies (only dev dependencies: TypeScript, Vite)

## Key Simulation Parameters

- **Chainring teeth (f)**: 32-60 teeth on front gear
- **Sprocket teeth (r)**: 10-25 teeth on rear gear
- **Chainstay length (cs)**: 380-430mm distance between gears (350-450mm in finder)
- **Chain links (cl)**: 80-130 links (each link = 12.7mm), supports half-link chains
- **Chain wear**: 0-2% elongation simulation
- **RPM**: -120 to 120 (negative for reverse)
- **Skid patches**: Automatically calculated for fixed-gear setups (single-leg and ambidextrous)

Derailleur mode parameters (fixed f / r / cl sliders are hidden, cs / wear / speed / rpm are shared):

- **Presets**: drivetrain, chainrings, cassette, rear derailleur (cage length, rated capacity, rated max cog)
- **Chain links**: 80-140, even only (Auto button applies the recommended length)
- **Cage length**: 50-110 mm
- **B-gap**: 2-20 mm (tooth tip to tooth tip, active cog to guide pulley)
- **Guide angle**: 80-130° (direction of the guide pulley from the rear axle, 90 = straight down)

Keyboard shortcuts (derailleur mode only, ignored when a form control has focus, a modifier is held or the ratio finder is open):

- **↑ / W**: bigger chainring, **↓ / S**: smaller chainring
- **← / A**: easier (bigger cog), **→ / D**: harder (smaller cog)
- Gear table cells (rows: big ring at the top, columns: smallest cog on the left) are clickable; cross-chain, too short and slack gears are marked

## Physics Constants

| Constant | Value | Description |
|----------|-------|-------------|
| HALF_LINK | 12.7mm | Standard chain pitch (half of 25.4mm) |
| MAX_ITERATIONS | 50 | Prevent infinite loops in constraint solver |
| ANGLE_STEP | 0.01 rad | Per-iteration angle increment (~0.57°) |
| ANGLE_TOLERANCE | 0.00000001 | Convergence threshold |
| COLLISION_TOLERANCE | 0.001 | Teeth engagement tolerance |
| CATENARY_POINTS | 100 | Interpolation points for slack chain |

`DERAILLEUR_CONSTANTS` (derailleur mode):

| Constant | Value | Description |
|----------|-------|-------------|
| TOOTH_TIP | 3.5mm | Pitch circle to tooth tip (B-gap is tip to tip) |
| PHI_MIN_DEG | 10° | Cage forward stop (screen angle, 0 = forward, 90 = down) |
| PHI_MAX_DEG | 160° | Cage rear stop (spring side) |
| CAGE_SAMPLES | 32 | Cage angle samples before bisection |
| CAGE_BISECT_ITER | 50 | Max bisection iterations |
| CAGE_TOLERANCE_MM | 1e-4 | Loop length tolerance |
| SHIFT_TRAVEL_LINKS | 10 | Links of chain travel to complete a shift |
| SNAP_SOFT_FACTOR | 0.25 | Per-frame re-seating factor after a shift |
| WHEEL_CIRC_MM | 2100 | Wheel circumference (speed, development) |
| WHEEL_DIAMETER_IN | 26.3 | Wheel diameter (gear inches) |
| CROSS_CHAIN_DEG | 2.5° | Lateral chain angle above which a gear is cross-chained |
| CHAINLINE_MM | 45 | Chainline |
| RING_SPACING_MM | 6.5 | Chainring spacing |
| HANGER_X / HANGER_Y | -20 / 22 | Derailleur hanger position (drawing only) |

## Ratio Finder Scoring Algorithm

The Chainring Finder is a fixed-gear tool: its button is hidden in derailleur mode (`.fixed-only`).

The finder uses a weighted multi-factor scoring system:

```
score = coverage × (0.35 + 0.30 × countScore + 0.20 × evennessScore + 0.15 × reusabilityScore)
```

- **Coverage (35%)**: How much of target ratio range is achieved
- **Count (30%)**: Number of available ratios (logarithmic, max 15 expected)
- **Evenness (20%)**: How uniformly spaced the ratios are (RMSE-based)
- **Reusability (15%)**: How many cogs are shared across chainrings
