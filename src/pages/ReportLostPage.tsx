import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { CAMPUS_LOCATIONS, ITEM_CATEGORIES } from '../shared/types';

export function ReportLostPage() {
  const { user, refreshUnreadCount } = useAuth();
  const navigate = useNavigate();

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [lostAt, setLostAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [location, setLocation] = useState<string>(CAMPUS_LOCATIONS[0]);
  const [primaryColor, setPrimaryColor] = useState('');
  const [brand, setBrand] = useState('');
  const [distinctiveFeatures, setDistinctiveFeatures] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setImageFile(null);
      setPreviewUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please select a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be under 5MB.');
      return;
    }
    setError(null);
    setImageFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('Please sign in first to submit a lost-item report.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('item_name', itemName.trim());
      fd.append('category', category);
      fd.append('description', description.trim());
      fd.append('lost_at', new Date(lostAt).toISOString());
      fd.append('location', location);
      fd.append('primary_color', primaryColor.trim());
      fd.append('brand', brand.trim());
      fd.append('distinctive_features', distinctiveFeatures.trim());
      fd.append('private_verification_details', privateDetails.trim());
      if (imageFile) {
        fd.append('image', imageFile);
      }

      const res = await api.reportLost(fd);
      await refreshUnreadCount();
      if (res.matches.length > 0) {
        navigate('/matches');
      } else {
        navigate(`/items/lost/${res.report.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit lost report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
          Report Lost Item
        </h1>
        <p className="text-sm text-slate-400">
          Submit your item details and photo. The Orchestrator will analyse the photo and scan
          for matching found reports immediately.
        </p>
      </div>

      {!user && (
        <div className="bg-[#111319] border border-indigo-500/30 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-slate-300">
            Sign in with a campus account or demo persona before submitting a report.
          </p>
          <Link
            to="/auth"
            className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg"
          >
            Sign In
          </Link>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 text-rose-200 px-4 py-3 rounded-lg text-sm"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="lost-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Item Name
            </label>
            <input
              id="lost-name"
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="e.g. Black Commuter Backpack"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label htmlFor="lost-category" className="block text-xs font-medium text-slate-300 mb-1.5">
              Category
            </label>
            <select
              id="lost-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:border-indigo-500"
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
          <label htmlFor="lost-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
            Public Description
          </label>
          <textarea
            id="lost-desc"
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe appearance, size, material, and where it was last seen..."
            className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="lost-datetime" className="block text-xs font-medium text-slate-300 mb-1.5">
              Date &amp; Approximate Time Lost
            </label>
            <input
              id="lost-datetime"
              type="datetime-local"
              required
              value={lostAt}
              onChange={(e) => setLostAt(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label htmlFor="lost-location" className="block text-xs font-medium text-slate-300 mb-1.5">
              Last Known Campus Location
            </label>
            <select
              id="lost-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:border-indigo-500"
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
            <label htmlFor="lost-color" className="block text-xs font-medium text-slate-300 mb-1.5">
              Primary Colour
            </label>
            <input
              id="lost-color"
              type="text"
              required
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              placeholder="e.g. Black, Silver, Navy"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label htmlFor="lost-brand" className="block text-xs font-medium text-slate-300 mb-1.5">
              Brand (Optional)
            </label>
            <input
              id="lost-brand"
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g. Sony, Herschel, Apple"
              className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="lost-features" className="block text-xs font-medium text-slate-300 mb-1.5">
            Distinctive Visible Characteristics
          </label>
          <input
            id="lost-features"
            type="text"
            value={distinctiveFeatures}
            onChange={(e) => setDistinctiveFeatures(e.target.value)}
            placeholder="e.g. Silver metal zippers, padded handle, minor scuff on bottom corner"
            className="w-full px-3.5 py-2.5 text-sm bg-[#090A0D] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* Confidential Private Verification Details */}
        <div className="p-4 bg-[#090A0D] border border-indigo-500/25 rounded-lg space-y-2">
          <label
            htmlFor="lost-private"
            className="flex items-center gap-2 text-xs font-semibold text-indigo-300"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Private Ownership Verification Details (Confidential)</span>
          </label>
          <p className="text-xs text-slate-400">
            Hidden from public browse and finders. Used only by the Verification Agent to generate
            ownership challenge questions (e.g. hidden contents, serial digits, internal sticker,
            keychain).
          </p>
          <textarea
            id="lost-private"
            required
            rows={2}
            value={privateDetails}
            onChange={(e) => setPrivateDetails(e.target.value)}
            placeholder="e.g. Cobalt blue enamel compass keychain inside the front pocket and red Robotics Lab sticker inside laptop sleeve."
            className="w-full px-3.5 py-2.5 text-sm bg-[#111319] border border-white/[0.12] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div>
          <label htmlFor="lost-image" className="block text-xs font-medium text-slate-300 mb-1.5">
            Reference Photo (JPEG, PNG, or WebP, max 5MB)
          </label>
          <label
            htmlFor="lost-image"
            className="flex flex-col items-center justify-center border border-dashed border-white/[0.16] hover:border-indigo-500/50 rounded-lg p-5 cursor-pointer bg-[#090A0D] transition-colors"
          >
            <Upload className="w-5 h-5 text-indigo-400 mb-1.5" />
            <span className="text-xs text-slate-300">
              {imageFile ? imageFile.name : 'Select an image file for Image Intelligence analysis'}
            </span>
            <input
              id="lost-image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
          {previewUrl && (
            <img
              src={previewUrl}
              alt="Selected lost item preview"
              className="mt-3 h-40 w-auto rounded-lg border border-white/[0.08] object-cover"
            />
          )}
        </div>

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
            {submitting ? 'Running AI Agents...' : 'Submit Lost Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
