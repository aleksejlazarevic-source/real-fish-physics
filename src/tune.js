// The sliders. A tune is a plain object of multiples; each species' file holds its defaults and the range every value may take.
import { clamp } from './math.js';

/** Copies the values it knows from `values` into `tune`, held to `range` and rounded to steps of .05. Ignores the rest. */
export function applyTune(tune, range, values) {
  for (const key in range) {
    const v = values?.[key];
    if (v != null && v !== '' && isFinite(v)) tune[key] = +(Math.round(clamp(+v, ...range[key]) * 20) / 20).toFixed(2);
  }
  return tune;
}

/** Reads `?name=1,2,3` (in the order of `range`) or `?name={"key":1,...}` from the page address. Returns null when there is none. */
export function tuneFromURL(name, range) {
  const text = new URLSearchParams(globalThis.location?.search ?? '').get(name)?.trim();
  if (!text) return null;
  try {
    const v = text[0] === '{' ? JSON.parse(text) : text.split(',');
    return Array.isArray(v) ? Object.fromEntries(Object.keys(range).map((key, i) => [key, v[i]])) : v;
  } catch {
    return null;
  }
}
