'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import type { ThemeTokens } from '@shabankyo/shared';

const LazyThreeCanvas = dynamic(() => import('./HeroThreeCanvas'), {
  ssr: false,
  loading: () => null,
});

interface Props {
  enabled: boolean;
  tokens: ThemeTokens;
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

export function HeroThreeEnhancement({ enabled, tokens }: Props) {
  const [idleReady, setIdleReady] = useState(false);
  const [canRenderWebGL, setCanRenderWebGL] = useState(false);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const webgl = !reducedMotion && detectWebGL();
    setCanRenderWebGL(webgl);

    // Defer 3D chunk hydration until browser idle so LCP is never delayed
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => setIdleReady(true), { timeout: 600 });
      return () => win.cancelIdleCallback?.(id);
    }

    const timer = window.setTimeout(() => setIdleReady(true), 120);
    return () => window.clearTimeout(timer);
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      data-testid="three-hero-layer"
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      {idleReady && canRenderWebGL ? <LazyThreeCanvas tokens={tokens} /> : null}
    </div>
  );
}
