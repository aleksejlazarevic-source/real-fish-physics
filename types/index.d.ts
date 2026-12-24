import type { Activity, KoiTune, MoodReport, SharkTune, Species, Swimmer, World } from './world.js';

export type {
  Activity,
  HitShape,
  KoiTune,
  Mood,
  MoodName,
  MoodReport,
  Point2D,
  RayAxisSample,
  RayMesh,
  Ripple,
  SharkTune,
  Species,
  Swimmer,
  SwimmerTarget,
  SwimmerView,
  TrailSample,
  World,
  WorldOptions,
} from './world.js';

export interface LagoonOptions {
  /**
   * Base folder URL holding the `.webp` sprites. Must end with a trailing slash (e.g. `'/fish/'`).
   * Defaults to `../assets/` relative to `src/engine.js`. When using a bundler, copy `assets/` to a public
   * folder and pass its trailing-slash URL here, or pass `resolve`.
   */
  assets?: string | URL;
  /** Maps a sprite filename (e.g. `'eagle-ray.webp'`) to a URL or data URI. Overrides `assets`. */
  resolve?: (file: string) => string;
  /** Deterministic replay seed. Omit or pass null for crypto-seeded unique runs. */
  seed?: string | number | null;
  /** Initial swimming activity preset ('roam' | 'calm' | 'lively'). */
  activity?: Activity;
  /** Optional partial overrides for the koi tuning parameters. */
  koi?: Partial<KoiTune> | null;
  /** Optional partial overrides for the shark tuning parameters. */
  sharkTune?: Partial<SharkTune> | null;
  /** Optional FPS callback invoked roughly every 0.65 s while playing. */
  onRate?: (fps: number) => void;
}

export interface Lagoon {
  /** Headless 120 Hz simulation instance backing this lagoon. */
  readonly world: World;
  /** Primary WebGL2 canvas element appended to the stage. */
  readonly canvas: HTMLCanvasElement;
  readonly playing: boolean;
  readonly visible: boolean;
  /** Current backing-store pixel dimensions [width, height] of the WebGL2 canvas. */
  readonly resolution: [number, number];
  play(): void;
  pause(): void;
  setActivity(name: Activity): void;
  /** Updates any subset of koi tuning parameters and returns all four; call with no arguments to read them. */
  tuneKoi(values?: Partial<KoiTune> | null): KoiTune;
  /** Updates any subset of shark tuning parameters and returns all three; call with no arguments to read them. */
  tuneSharks(values?: Partial<SharkTune> | null): SharkTune;
  /** Copy of the current shark tuning parameters. */
  readonly sharkTune: SharkTune;
  /** Snapshot of all six moods, speeds and beat rates. */
  readonly moods: MoodReport[];
  setSlowMotion(on: boolean): void;
  showSpines(on: boolean): void;
  /** Tracks a single swimmer in close-up, or pass null to return to the full lagoon view. */
  follow(species: Species | null): void;
  /** Drops a ripple at world coordinates (2400 x 1350) and invites the nearest swimmer over if walls allow. */
  beckon(x: number, y: number): Swimmer;
  /** Converts a mouse or touch event on the stage into lagoon world coordinates [x, y]. */
  locate(event: Pick<MouseEvent, 'clientX' | 'clientY'>): [number, number];
  /** Pauses playback, advances to simulation time t (seconds), and renders that exact frame. */
  frame(t: number): void;
  /** Stops the loop, detaches observers, removes canvases, and releases the WebGL2 context. */
  destroy(): void;
}

export declare function createLagoon(stage: HTMLElement, options?: LagoonOptions): Promise<Lagoon>;
