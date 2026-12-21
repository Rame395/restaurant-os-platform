'use client';

import { useEffect, useState } from 'react';

export function ScrollProgress() {
  const [ratio, setRatio] = useState(0);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      ticking = false;
      const root = document.documentElement;
      const max = root.scrollHeight - window.innerHeight;
      setRatio(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div
      className="prog"
      aria-hidden="true"
      style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
    />
  );
}
