// Shared numbers and small helpers. No dependencies.

/** Size of the lagoon in world units. Every position and length in the simulation uses these units. */
export const X = 2400;
export const Y = 1350;
/** Fixed physics step in seconds: 120 Hz, whatever the display does. */
export const dt = 1 / 120;

export const { sin, cos, hypot, abs, min, max, PI: pi } = Math;
export const TAU = pi * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
/** Smoothstep on [0, 1], clamped outside. */
export const smooth = (u) => ((u = clamp(u, 0, 1)), u * u * (3 - 2 * u));
/** Wraps an angle to (-pi, pi]. */
export const wrap = (a) => Math.atan2(sin(a), cos(a));
/** Distance from a point to the nearest wall. Negative outside. */
export const margin = (x, y) => min(x, y, X - x, Y - y);
/** Base64 of little-endian int16 values, as used by the motion tables. */
export const decode = (text) => new Int16Array(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer);
