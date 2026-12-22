'use client';

import { useEffect, useState } from 'react';
import { getArtworkSvg, getDishPhotoBackdropSvg } from '@/lib/artwork';

interface ArtworkFrameProps {
  artKey: string;
  label: string;
  imageUrl?: string | null;
  isSpecial?: boolean;
  className?: string;
}

export function ArtworkFrame({
  artKey,
  label,
  imageUrl = null,
  isSpecial = false,
  className = '',
}: ArtworkFrameProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const showPhoto = Boolean(imageUrl && !imgFailed);
  const svgHtml = showPhoto
    ? getDishPhotoBackdropSvg(artKey, isSpecial)
    : getArtworkSvg(artKey, label, isSpecial);

  return (
    <div className={`ph ${className}`.trim()}>
      {showPhoto ? (
        <div className="ph-in">
          <div className="contents" dangerouslySetInnerHTML={{ __html: svgHtml }} />
          <div className="ph-plate-wrap">
            <div className="ph-plate dishg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl!}
                alt={label}
                loading="lazy"
                onError={() => setImgFailed(true)}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="ph-in" dangerouslySetInnerHTML={{ __html: svgHtml }} />
      )}
    </div>
  );
}
