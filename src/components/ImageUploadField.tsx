import React, { useEffect, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { validateClientImageFile } from '../lib/itemFilters';

interface ImageUploadFieldProps {
  id: string;
  label: string;
  emptyPrompt: string;
  previewAlt: string;
  file: File | null;
  onFileSelect: (file: File | null) => void;
  onValidationError: (message: string | null) => void;
}

export function ImageUploadField({
  id,
  label,
  emptyPrompt,
  previewAlt,
  file,
  onFileSelect,
  onValidationError,
}: ImageUploadFieldProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] || null;
    if (!selected) {
      onFileSelect(null);
      onValidationError(null);
      return;
    }
    const err = validateClientImageFile(selected);
    if (err) {
      onValidationError(err);
      e.target.value = '';
      return;
    }
    onValidationError(null);
    onFileSelect(selected);
  };

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-300 mb-1.5">
        {label}
      </label>
      <label
        htmlFor={id}
        className="flex flex-col items-center justify-center border border-dashed border-white/[0.16] hover:border-indigo-400/60 focus-within:ring-2 focus-within:ring-indigo-400 focus-within:border-indigo-400 rounded-lg p-5 cursor-pointer bg-[#090A0D] transition-colors"
      >
        <Upload className="w-5 h-5 text-indigo-400 mb-1.5" aria-hidden="true" />
        <span className="text-xs text-slate-300 text-center">
          {file ? file.name : emptyPrompt}
        </span>
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleChange}
          className="sr-only"
        />
      </label>
      {previewUrl && (
        <div className="mt-3 relative inline-block">
          <img
            src={previewUrl}
            alt={previewAlt}
            className="h-40 w-auto rounded-lg border border-white/[0.08] object-cover"
          />
          <button
            type="button"
            aria-label="Remove selected image"
            onClick={() => {
              onFileSelect(null);
              onValidationError(null);
            }}
            className="absolute -top-2 -right-2 p-1.5 rounded-full bg-[#181B24] hover:bg-[#232734] text-slate-200 border border-white/20"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
