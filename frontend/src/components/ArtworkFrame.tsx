'use client';

import { useEffect, useState } from 'react';
import { getArtworkSvg, getDishPhotoBackdropSvg } from '@/lib/artwork';

interface ArtworkFrameProps {
  artKey: string;
  label: string;
  imageUrl?: string | null;
  photoStyle?: 'plate' | 'cover';
  isSpecial?: boolean;
  className?: string;
}

export function ArtworkFrame({
  artKey,
  label,
  imageUrl = null,
  photoStyle = 'plate',
  isSpecial = false,
  className = '',
}: ArtworkFrameProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const showPhoto = Boolean(imageUrl && !imgFailed);
  const svgHtml = showPhoto
    ? photoStyle === 'cover'
      ? ''
      : getDishPhotoBackdropSvg(artKey, isSpecial)
    : getArtworkSvg(artKey, label, isSpecial);

  return (
    <div className={`ph ${className}`.trim()}>
      {showPhoto ? (
        photoStyle === 'cover' ? (
          <div className="ph-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl!}
              alt={label}
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
          </div>
        ) : (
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
        )
      ) : (
        <div className="ph-in" dangerouslySetInnerHTML={{ __html: svgHtml }} />
      )}
    </div>
  );
}
