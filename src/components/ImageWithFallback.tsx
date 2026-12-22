import { useState } from 'react';
import { safeExternalUrl } from '../lib/format';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  crossOrigin?: 'anonymous' | 'use-credentials';
  loading?: 'lazy' | 'eager';
  decoding?: 'async' | 'auto' | 'sync';
  fetchPriority?: 'high' | 'low' | 'auto';
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
  fallbackTitle,
  crossOrigin,
  loading = 'lazy',
  decoding = 'async',
  fetchPriority,
}: ImageWithFallbackProps) {
  const [failed, setFailed] = useState(false);
  const validSrc = safeExternalUrl(src);

  if (!validSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F3EDE3] border border-[#E8DFD2] text-[#6E6357] p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <svg className="w-7 h-7 mb-2 text-[#B59153]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25">
          <path d="M12 3l2.2 3.5L18 8l-2 10H8L6 8l3.8-1.5L12 3z" strokeLinejoin="round" />
          <path d="M9 18l-1 3h8l-1-3" strokeLinejoin="round" />
        </svg>
        <span className="text-xs leading-snug max-w-[160px] truncate">{fallbackTitle || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={validSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      crossOrigin={crossOrigin}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
