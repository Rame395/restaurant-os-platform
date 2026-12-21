import { getArtworkSvg } from '@/lib/artwork';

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
  const svgHtml = !imageUrl ? getArtworkSvg(artKey, label, isSpecial) : '';

  return (
    <div className={`ph ${className}`.trim()}>
      {imageUrl ? (
        <div className="ph-in">
          <img src={imageUrl} alt={label} loading="lazy" />
        </div>
      ) : (
        <div className="ph-in" dangerouslySetInnerHTML={{ __html: svgHtml }} />
      )}
    </div>
  );
}
