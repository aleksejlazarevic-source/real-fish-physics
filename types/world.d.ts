export type Activity = 'roam' | 'calm' | 'lively';

export type Species = 'ray' | 'leopard' | 'sanke' | 'kohaku' | 'yamabuki' | 'blacktip';

export interface KoiTune {
  /** Bend at the shoulders, as a multiple of the lab trout midline (0.75..1.75, default 1.05). */
  headFlex: number;
  /** Bend at the tail, as a multiple of the lab trout midline (0.75..1.45, default 1.15). */
  tailWave: number;
  /** Cruising speed multiplier; tail-beat frequency follows automatically (0.6..1.4, default 1.3). */
  speed: number;
  /** Course curvature and run length multiplier (0.5..2.0, default 2). */
  curiosity: number;
}

/** Shared by both sharks. */
export interface SharkTune {
  /** Push of a stroke and the speed it is ridden up to (0.7..1.3, default 0.8). */
  power: number;
  /** Body wave size, as a multiple of the lab catshark midline (0.7..1.3, default 0.95). */
  wave: number;
  /** How long a coast lasts between surges (0.5..2.0, default 1.1). */
  glide: number;
}

export type MoodName = 'calm' | 'cruise' | 'lively';

/** A swimmer's own energy cycle: held 7..18 s, then eased over 2.5..4.5 s. Independent of the other five. */
export interface Mood {
  readonly name: MoodName;
  /** Pace multiplier right now (about 0.72..1.42; 1 is the pace the animal was tuned at). */
  readonly energy: number;
  /** Energy it is easing to, or already holds. */
  readonly goal: number;
  /** True while easing from one mood to the next. */
  readonly shifting: boolean;
}

/** One row of `world.moods`. */
export interface MoodReport {
  species: Species;
  mood: MoodName;
  energy: number;
  goal: number;
  shifting: boolean;
  /** Speed in body lengths per second. */
  v: number;
  /** Tail or wing beats per second. */
  hz: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Ripple {
  x: number;
  y: number;
  t: number;
}

export interface TrailSample {
  x: number;
  y: number;
  t: number;
  v: number;
}

export interface HitShape {
  x: number;
  y: number;
  r: number;
}

export interface SwimmerTarget {
  x: number;
  y: number;
  until: number;
}

export interface RayAxisSample {
  x: number;
  y: number;
  /** Spine heading angle in radians at position s. */
  a: number;
  /** Height above the seabed in world units (absolute; already includes `f.z`, do not add `f.z`). */
  z: number;
}

export interface RayMesh {
  /** Recomputes the flexible wing-sheet vertices from the current pose. */
  wings(): void;
  /**
   * Interleaved vertex buffer: 8 floats per vertex [x, y, height, flex, u, v, normalX, normalY],
   * where `height` is absolute height above the seabed (already includes `f.z`).
   * Only vertices referenced by `index` are valid; ignore unreferenced slots.
   */
  verts: Float32Array;
  /** Triangle index buffer for the wing sheet and whip tail. */
  index: Uint16Array;
  /** Number of indices belonging to the disc/wings before the whip tail. */
  disc: number;
  /** Snout-to-pelvic body scale in world units. */
  B: number;
  /** Samples the ray's curved body axis from snout (s = 0) to pelvic fins (s = 1). */
  at(s: number): RayAxisSample;
}

/**
 * Display pose populated by `world.interpolate(alpha)`.
 * Created via `Object.create(swimmer)`, so non-interpolated properties (including `h`, `speed`, `hz`, `mesh`)
 * inherit directly from the latest physics step. Only `x`, `y`, `bank`, `effort`, `flare`, `points`, and `ribs`
 * are linearly blended between the previous and current fixed steps.
 */
export interface SwimmerView extends Swimmer {
  /** Interpolated x position in world units (blended between the last two 120 Hz steps). */
  x: number;
  /** Interpolated y position in world units (blended between the last two 120 Hz steps). */
  y: number;
  /** Interpolated signed bank amount (positive = right turn; scaled per species in shaders/wings). */
  bank: number;
  /** Interpolated koi swimming effort scalar (undefined on ray/sharks). */
  effort?: number;
  /** Interpolated caudal-blade water load on the blacktip shark (0 on leopard; undefined on ray/koi). */
  flare?: number;
  /** 33 interpolated spine joints from snout (0) to tail tip (32) in world units (2400 x 1350). */
  points: Point2D[];
  /**
   * Interpolated render buffer:
   * - sharks: 132 floats (33 x [x, y, backTangentX, backTangentY])
   * - koi: 200 floats (33 spine stations + 7+7 tail lobes + 2 pectoral fins at [188..195] + 1 tail scalar pack)
   * - ray: 9848 floats (interpolated `mesh.verts`; only vertices referenced by `mesh.index` are valid)
   */
  ribs: Float32Array;
}

export interface Swimmer {
  id: number;
  species: Species;
  name: string;
  /** Body length from snout to tail tip in world units. */
  L: number;
  /** Current position in world units (lagoon is 2400 x 1350). */
  x: number;
  y: number;
  /** Heading in radians (unwrapped continuous angle; may exceed ±2π over time). */
  h: number;
  /** Fixed depth layer height above the seabed in world units (112..450). */
  z: number;
  /** Minimum clearance from the lagoon walls in world units. */
  pad: number;
  /** Forward speed in world units per second. */
  speed: number;
  /** Signed bank amount (positive on right turns; scaled per species—e.g. 0.24 rad/unit on ray, 0.33..0.43 in shark shaders). */
  bank: number;
  turn: string;
  target: SwimmerTarget | null;
  trail: TrailSample[];
  shapes: HitShape[];
  /** 33 spine joints from snout (0) to tail tip (32) at the latest step. For smooth display, read `view.points`. */
  points: Point2D[];
  /**
   * Uninterpolated shader rib buffer on sharks (132 floats) and koi (200 floats; pectoral fins at [188..195]);
   * undefined on ray (which uses `mesh`). For smooth display, read `view.ribs`.
   */
  ribs?: Float32Array;
  /** Present on the spotted eagle ray ('ray'); undefined on sharks and koi. For blended vertices, read `view.ribs`. */
  mesh?: RayMesh;
  /** Caudal-blade water load on the blacktip shark (0 on leopard shark; undefined on ray and koi). */
  flare?: number;
  /** Tail or wing beats per second. */
  hz: number;
  /** Sharks only: true while stroking to build speed, false while gliding (undefined on ray and koi). */
  pushing?: boolean;
  /** Independent energy cycle; sets pace and beat together. */
  readonly mood: Mood;
  /** Koi swimming effort scalar (undefined on ray and sharks). */
  effort?: number;
  /** Blended pose populated by `world.interpolate(alpha)`. */
  view: SwimmerView;
  /** Advances this swimmer by one fixed 1/120 s step. */
  advance(): void;
}

export interface WorldOptions {
  /** Deterministic replay seed. Omit or pass null for crypto-seeded unique runs. */
  seed?: string | number | null;
  /** Initial swimming activity preset ('roam' | 'calm' | 'lively'). */
  activity?: Activity;
  /** Optional partial overrides for the koi tuning parameters. */
  koi?: Partial<KoiTune> | null;
  /** Optional partial overrides for the shark tuning parameters. */
  sharkTune?: Partial<SharkTune> | null;
}

export interface World {
  readonly seed: string | number | null;
  /** Elapsed simulation time in seconds. */
  clock: number;
  /** Total fixed 1/120 s steps executed. */
  steps: number;
  /** Current index into ACTIVITIES (0 = roam, 1 = calm, 2 = lively). */
  mode: number;
  /** All six swimmers sorted by id: ray, leopard, sanke, kohaku, yamabuki, blacktip. */
  swimmers: Swimmer[];
  /** All six swimmers sorted deepest-first by z for painter's-order rendering. */
  layers: Swimmer[];
  /** Most recent beckon ripple, or null. */
  ripple: Ripple | null;
  /** Active koi tuning values read on every physics step. */
  koi: KoiTune;
  /** Active shark tuning values read on every physics step. */
  sharkTune: SharkTune;
  /** Snapshot of all six moods, speeds and beat rates, in the order of `swimmers`. */
  readonly moods: MoodReport[];
  /** Sets the swimming activity preset ('roam', 'calm', or 'lively'). */
  setActivity(name: Activity): void;
  /** Updates any subset of koi tuning parameters (clamped & rounded to 0.05) and returns all four. */
  tuneKoi(values?: Partial<KoiTune> | null): KoiTune;
  /** Updates any subset of shark tuning parameters (clamped & rounded to 0.05) and returns all three. */
  tuneSharks(values?: Partial<SharkTune> | null): SharkTune;
  /** Advances the simulation by one fixed step of 1/120 s. */
  step(): void;
  /** Populates swimmer.view with poses blended between the previous and current step (alpha in 0..1). */
  interpolate(alpha?: number): void;
  /** Drops a ripple at (x, y) in world units (2400 x 1350) and invites the nearest swimmer over if walls allow. */
  beckon(x: number, y: number): Swimmer;
}

export declare const ACTIVITIES: readonly ['roam', 'calm', 'lively'];

export declare function createWorld(options?: WorldOptions): World;
