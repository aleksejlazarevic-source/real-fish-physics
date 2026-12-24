// Example React + Vite component wrapping createLagoon().
// For Next.js App Router, uncomment the directive below:
// 'use client';
//
// Setup:
//   1. npm install github:aleksejlazarevic-source/real-fish-physics
//   2. Copy node_modules/real-fish-physics/assets/*.webp -> public/fish/
//   3. Pass assets="/fish/" (keep the trailing slash!)
import { useEffect, useRef } from 'react';
import { createLagoon, type Activity, type KoiTune, type Lagoon, type Species } from 'real-fish-physics';

export interface LagoonViewProps {
  /** Public static folder containing the copied .webp sprites (must end with '/'). */
  assets?: string;
  activity?: Activity;
  follow?: Species | null;
  /** Partial koi overrides applied via tuneKoi() (omitted keys keep their current value). */
  koi?: Partial<KoiTune>;
  seed?: string | number | null;
  /** Called if WebGL2 is unavailable or sprite assets fail to load. */
  onError?: (error: Error) => void;
  className?: string;
}

export function LagoonView({
  assets = '/fish/',
  activity = 'roam',
  follow = null,
  koi,
  seed = null,
  onError,
  className,
}: LagoonViewProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const lagoonRef = useRef<Lagoon | null>(null);
  // Keep latest props in a ref so changes that arrive while createLagoon() is still loading are applied on resolve.
  const latestRef = useRef({ activity, follow, koi, onError });
  latestRef.current = { activity, follow, koi, onError };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    // Guard async initialization so React StrictMode double-mount never leaks a WebGL2 context.
    let cancelled = false;
    const initial = latestRef.current;
    createLagoon(stage, { assets, activity: initial.activity, koi: initial.koi, seed })
      .then((lagoon) => {
        if (cancelled) {
          lagoon.destroy();
          return;
        }
        lagoonRef.current = lagoon;
        const cur = latestRef.current;
        lagoon.setActivity(cur.activity);
        lagoon.follow(cur.follow);
        if (cur.koi) lagoon.tuneKoi(cur.koi);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        latestRef.current.onError?.(error);
      });

    return () => {
      cancelled = true;
      lagoonRef.current?.destroy();
      lagoonRef.current = null;
    };
  }, [assets, seed]);

  useEffect(() => {
    lagoonRef.current?.setActivity(activity);
  }, [activity]);

  useEffect(() => {
    lagoonRef.current?.follow(follow);
  }, [follow]);

  useEffect(() => {
    if (koi) lagoonRef.current?.tuneKoi(koi);
  }, [koi?.headFlex, koi?.tailWave, koi?.speed, koi?.curiosity]);

  return (
    <div
      ref={stageRef}
      className={className}
      style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9' }}
      onPointerDown={(event) => {
        const lagoon = lagoonRef.current;
        if (lagoon && event.button === 0) lagoon.beckon(...lagoon.locate(event));
      }}
    />
  );
}
