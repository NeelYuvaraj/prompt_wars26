import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { CAMPUS_LOCATIONS, ITEM_CATEGORIES } from '../shared/types';
import { StatusBanner } from '../components/StatusBanner';
import { ImageUploadField } from '../components/ImageUploadField';

export function ReportFoundPage() {
  const { user, refreshUnreadCount } = useAuth();
  const navigate = useNavigate();

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [foundAt, setFoundAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [location, setLocation] = useState<string>(CAMPUS_LOCATIONS[0]);
  const [primaryColor, setPrimaryColor] = useState('');
  const [brand, setBrand] = useState('');
  const [visibleCharacteristics, setVisibleCharacteristics] = useState('');
  const [storageLocation, setStorageLocation] = useState('Science Library Security Desk');
  const [imageFile, setImageFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('Please sign in first to submit a found-item report.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('item_name', itemName.trim());
      fd.append('category', category);
      fd.append('description', description.trim());
      fd.append('found_at', new Date(foundAt).toISOString());
      fd.append('location', location);
      fd.append('primary_color', primaryColor.trim());
      fd.append('brand', brand.trim());
      fd.append('visible_characteristics', visibleCharacteristics.trim());
      fd.append('storage_location', storageLocation.trim());
      if (imageFile) {
        fd.append('image', imageFile);
      }

      const res = await api.reportFound(fd);
      await refreshUnreadCount();
      if (res.matches.length > 0) {
        navigate('/matches');
      } else {
        navigate(`/items/found/${res.report.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit found report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
          Report Found Item
        </h1>
        <p className="text-sm text-slate-400">
          Log an item found on campus. Our Multi-Agent Orchestrator will inspect the photo, match
          against open lost reports, and alert potential owners automatically.
        </p>
      </div>

      {!user && (
        <div className="bg-[#111319] border border-indigo-500/30 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-slate-300">
            Sign in with a campus account or demo persona before submitting a found report.
          </p>
          <Link
            to="/auth"
            className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg"
          >
            Sign In
          </Link>
        </div>
      )}

      <StatusBanner variant="error" message={error} />

      <form
        onSubmit={handleSubmit}
        className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="found-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Item Name
            </label>
            <input
              id="found-name"
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="e.g. Black Nylon Backpack"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
            />
          </div>
          <div>
            <label htmlFor="found-category" className="block text-xs font-medium text-slate-300 mb-1.5">
              Category
            </label>
            <select
              id="found-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:border-indigo-400"
            >
              {ITEM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="found-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
            Description
          </label>
          <textarea
            id="found-desc"
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe exterior condition and where exactly you found it..."
            className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="found-datetime" className="block text-xs font-medium text-slate-300 mb-1.5">
              Date &amp; Time Found
            </label>
            <input
              id="found-datetime"
              type="datetime-local"
              required
              value={foundAt}
              onChange={(e) => setFoundAt(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:border-indigo-400"
            />
          </div>
          <div>
            <label htmlFor="found-location" className="block text-xs font-medium text-slate-300 mb-1.5">
              Location Found
            </label>
            <select
              id="found-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:border-indigo-400"
            >
              {CAMPUS_LOCATIONS.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="found-color" className="block text-xs font-medium text-slate-300 mb-1.5">
              Primary Colour
            </label>
            <input
              id="found-color"
              type="text"
              required
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              placeholder="e.g. Black, Silver, Charcoal"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
            />
          </div>
          <div>
            <label htmlFor="found-brand" className="block text-xs font-medium text-slate-300 mb-1.5">
              Visible Brand (Optional)
            </label>
            <input
              id="found-brand"
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g. Unbranded or visible logo"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="found-features" className="block text-xs font-medium text-slate-300 mb-1.5">
              Visible Characteristics
            </label>
            <input
              id="found-features"
              type="text"
              value={visibleCharacteristics}
              onChange={(e) => setVisibleCharacteristics(e.target.value)}
              placeholder="e.g. Silver zippers, front compartment, mesh bottle pocket"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
            />
          </div>
          <div>
            <label htmlFor="found-storage" className="block text-xs font-medium text-slate-300 mb-1.5">
              Current Storage Location
            </label>
            <input
              id="found-storage"
              type="text"
              required
              value={storageLocation}
              onChange={(e) => setStorageLocation(e.target.value)}
              placeholder="e.g. Student Union Lost & Found Desk"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-400 focus:border-indigo-400"
            />
          </div>
        </div>

        <ImageUploadField
          id="found-image"
          label="Found Item Photo (JPEG, PNG, or WebP, max 5MB)"
          emptyPrompt="Upload photo for automated visual matching"
          previewAlt="Selected found item preview"
          file={imageFile}
          onFileSelect={setImageFile}
          onValidationError={setError}
        />

        <div className="pt-2 flex items-center justify-end gap-3">
          <Link
            to="/dashboard"
            className="px-4 py-2.5 text-xs font-medium text-slate-300 hover:text-white"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || !user}
            className="px-5 py-2.5 text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors"
          >
            {submitting ? 'Running AI Agents...' : 'Submit Found Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
