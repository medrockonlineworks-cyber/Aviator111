import React from 'react';
import { Layers, ShieldCheck, Square, ExternalLink } from 'lucide-react';

interface FloatingOverlayControlProps {
  supported: boolean;
  permissionGranted: boolean;
  running: boolean;
  statusMessage: string | null;
  onRequestPermission: () => void;
  onStartOverlay: () => void;
  onStopOverlay: () => void;
}

export const FloatingOverlayControl: React.FC<FloatingOverlayControlProps> = ({
  supported,
  permissionGranted,
  running,
  statusMessage,
  onRequestPermission,
  onStartOverlay,
  onStopOverlay,
}) => {
  return (
    <section className="bg-[#121722] border border-white/[0.08] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0B0E14] border border-white/[0.08] flex items-center justify-center text-sky-400 shrink-0 mt-0.5">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 leading-tight">
              Android Floating Overlay (Display Over Other Apps)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Float a draggable mini-panel with live Closest Range and quick odd entry on top of any other app or browser.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          {!supported ? (
            <span className="text-[11px] font-mono text-slate-400 bg-[#0B0E14] border border-white/[0.08] rounded-lg px-3 py-2">
              Android APK Feature (Install APK to enable)
            </span>
          ) : !permissionGranted ? (
            <button
              type="button"
              onClick={onRequestPermission}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Grant &ldquo;Display Over Other Apps&rdquo;
            </button>
          ) : running ? (
            <button
              type="button"
              onClick={onStopOverlay}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-100 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 rounded-lg transition-colors cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Floating Overlay
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartOverlay}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              Start Floating Overlay
            </button>
          )}
        </div>
      </div>

      {supported && permissionGranted && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            Permission granted · {running ? 'Overlay active on screen' : 'Ready to launch'}
          </span>
          <span>
            Drag header to move · Tap – to minimize · Type odd right inside overlay
          </span>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-[#0B0E14] border border-white/[0.08] px-3 py-2 text-xs text-slate-300">
          {statusMessage}
        </div>
      )}
    </section>
  );
};
