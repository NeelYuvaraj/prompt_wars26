import { useState } from 'react';
import { PackageSearch } from 'lucide-react';

interface ItemImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export function ItemImage({ src, alt, className = 'w-full h-48' }: ItemImageProps) {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center bg-[#12141C] border border-white/[0.06] text-slate-500`}
        aria-label={alt}
      >
        <PackageSearch className="w-7 h-7 mb-2 text-indigo-400/70" />
        <span className="text-xs text-slate-400 px-3 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={`${className} object-cover bg-[#12141C]`}
    />
  );
}
