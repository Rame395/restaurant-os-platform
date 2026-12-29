'use client';

import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
  label?: string;
  className?: string;
}

export function QrCodeSvg({
  value,
  size = 180,
  fgColor = '#1A1918',
  bgColor = '#FFFFFF',
  label,
  className = '',
}: QrCodeSvgProps) {
  const matrix = useMemo(() => {
    const safeVal = value.trim() || ' ';
    const qr = QRCode.create(safeVal, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (data[y * count + x]) {
          cells.push({ x, y });
        }
      }
    }
    return { count, cells };
  }, [value]);

  const quiet = 2;
  const vb = matrix.count + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${vb} ${vb}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label ?? `QR code for ${value}`}
      className={className}
    >
      <rect x={0} y={0} width={vb} height={vb} fill={bgColor} />
      {matrix.cells.map((cell) => (
        <rect
          key={`${cell.x}-${cell.y}`}
          x={cell.x + quiet}
          y={cell.y + quiet}
          width={1}
          height={1}
          fill={fgColor}
        />
      ))}
    </svg>
  );
}
