import { Eye } from 'lucide-react';
import type { ImageAnalysisRecord } from '../shared/types';

export function ImageAnalysisCard({ analysis }: { analysis: ImageAnalysisRecord }) {
  return (
    <section
      aria-label="Image Intelligence Agent Extraction"
      className="bg-[#111319] border border-white/[0.08] rounded-xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye className="w-4 h-4 text-indigo-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">
            Image Intelligence Agent Extraction
          </h2>
        </div>
        <span className="text-xs font-mono text-slate-400">
          Model: {analysis.model_used} · Mode: {analysis.ai_mode}
        </span>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-2 text-sm">
        <div>
          <dt className="text-xs text-slate-400">Object Type</dt>
          <dd className="text-slate-200 mt-0.5">{analysis.object_type}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Primary Colour</dt>
          <dd className="text-slate-200 mt-0.5">{analysis.primary_color}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Secondary Colour</dt>
          <dd className="text-slate-200 mt-0.5">{analysis.secondary_color || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Brand Markings</dt>
          <dd className="text-slate-200 mt-0.5">{analysis.brand_markings}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-slate-400">Shape</dt>
          <dd className="text-slate-200 mt-0.5">{analysis.shape}</dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06] text-xs">
        <div>
          <div className="text-slate-400 mb-1">Visible Features</div>
          <div className="text-slate-300">
            {analysis.visible_features.join(' · ') || 'None extracted'}
          </div>
        </div>
        <div>
          <div className="text-slate-400 mb-1">Distinctive Characteristics</div>
          <div className="text-slate-300">
            {analysis.distinctive_characteristics.join(' · ') || 'None extracted'}
          </div>
        </div>
      </div>
    </section>
  );
}
