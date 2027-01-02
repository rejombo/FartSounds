import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

const PROXY_HOSTS = [
  'dzcdn.net',
  'mzstatic.com',
  'sndcdn.com',
  'genius.com',
  'rapgenius.com',
  'scdn.co',
  'googleusercontent.com',
  'ggpht.com',
  'discogs.com',
  'ytimg.com',
];

/**
 * Routes external album covers through our same-origin `/api/cover` proxy
 * so clients blocked from dzcdn.net / mzstatic.com load covers cleanly with caching.
 */
export function proxiedCoverUrl(src?: string | null): string | null {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    const shouldProxy = PROXY_HOSTS.some((suffix) => host === suffix || host.endsWith('.' + suffix));
    if (shouldProxy) {
      return `/api/cover?url=${encodeURIComponent(trimmed)}`;
    }
  } catch {
    // ignore malformed URL
  }
  return trimmed;
}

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
  // 0 = try proxied URL, 1 = try raw direct URL fallback, 2 = failed placeholder
  const [stage, setStage] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setStage(0);
  }, [src]);

  const proxied = proxiedCoverUrl(src);
  const activeSrc =
    !src || stage === 2 ? null : stage === 0 && proxied ? proxied : src;

  if (!activeSrc) {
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
      src={activeSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (stage === 0 && proxied && proxied !== src) {
          setStage(1);
        } else {
          setStage(2);
        }
      }}
      className={`${sizeClass} ${roundedClass} ${className} shrink-0 object-cover bg-white/5 select-none transition-opacity duration-200`}
      draggable={false}
    />
  );
};
