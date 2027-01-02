import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkProps {
  src?: string | null;
  alt: string;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
}

export const Artwork: React.FC<ArtworkProps> = ({
  src,
  alt,
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-xl',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} ${roundedClass} ${className} shrink-0 flex items-center justify-center bg-[#242424] border border-white/[0.08]`}
      >
        <Disc3 className="w-1/2 h-1/2 text-[#85858B]" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} ${roundedClass} ${className} shrink-0 object-cover bg-white/5 select-none`}
      draggable={false}
    />
  );
};
