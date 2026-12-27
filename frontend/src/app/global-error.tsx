'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled root error:', error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          backgroundColor: '#F9F6F0',
          color: '#1A1918',
          fontFamily: 'system-ui, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <div
          style={{
            maxWidth: 460,
            width: '100%',
            backgroundColor: '#FFFFFF',
            border: '1px solid #DDD6C9',
            borderRadius: 6,
            padding: 28,
          }}
        >
          <p
            style={{
              margin: '0 0 8px',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: '#9E1B1B',
            }}
          >
            Application error
          </p>
          <h1 style={{ margin: '0 0 10px', fontSize: 26, lineHeight: 1.2 }}>
            We hit an unexpected issue
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: '#66615A', lineHeight: 1.55 }}>
            Reload the page to restore your session safely.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                height: 40,
                padding: '0 18px',
                borderRadius: 4,
                border: '1px solid #9E1B1B',
                backgroundColor: '#9E1B1B',
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
