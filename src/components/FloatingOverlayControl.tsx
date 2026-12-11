import React from 'react';
import { BookOpen, Layers, ShieldCheck, Square, ExternalLink, Radio } from 'lucide-react';

interface FloatingOverlayControlProps {
  supported: boolean;
  permissionGranted: boolean;
  running: boolean;
  autoRecordActive: boolean;
  statusMessage: string | null;
  onRequestPermission: () => void;
  onStartOverlay: () => void;
  onStopOverlay: () => void;
  onStartAutoRecord: () => void;
  onStopAutoRecord: () => void;
  onOpenGuide?: () => void;
}

export const FloatingOverlayControl: React.FC<FloatingOverlayControlProps> = ({
  supported,
  permissionGranted,
  running,
  autoRecordActive,
  statusMessage,
  onRequestPermission,
  onStartOverlay,
  onStopOverlay,
  onStartAutoRecord,
  onStopAutoRecord,
  onOpenGuide,
}) => {
  return (
    <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-black/85 border border-white/[0.15] flex items-center justify-center text-red-400 shrink-0 mt-0.5">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white leading-tight">
              Android Floating Overlay &amp; Auto-Record
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5 leading-relaxed">
              Tap Float, tap Auto, choose &ldquo;A single app&rdquo; &amp; Start, then select your Aviator game app or browser.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          {!supported ? (
            <span className="text-[11px] font-mono text-neutral-300 bg-black/85 border border-white/[0.15] rounded-lg px-3 py-2">
              Android APK Feature (Install APK to enable)
            </span>
          ) : !permissionGranted ? (
            <button
              type="button"
              onClick={onRequestPermission}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Grant &ldquo;Display Over Other Apps&rdquo;
            </button>
          ) : running ? (
            <>
              <button
                type="button"
                onClick={autoRecordActive ? onStopAutoRecord : onStartAutoRecord}
                className={`flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  autoRecordActive
                    ? 'text-emerald-200 bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-500/40'
                    : 'text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border-sky-500/35'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                {autoRecordActive ? 'Auto-Record ON' : 'Auto-Record Game'}
              </button>
              <button
                type="button"
                onClick={onStopOverlay}
                className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-100 bg-red-500/20 hover:bg-red-500/30 border border-red-500/35 rounded-lg transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                Stop Overlay
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onStartOverlay}
              className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              Start Floating Overlay
            </button>
          )}
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-200 bg-red-500/10 hover:bg-red-500/20 border border-red-400/30 rounded-lg transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>How to Use</span>
            </button>
          )}
        </div>
      </div>

      {supported && permissionGranted && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.15] text-[11px] text-neutral-300">
          <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            Permission granted ·{' '}
            {running
              ? autoRecordActive
                ? 'Auto-reading game history bar'
                : 'Overlay active on screen'
              : 'Ready to launch'}
          </span>
          <span>
            Tap Auto on overlay to record crashes live · Keep top game bar uncovered
          </span>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-black/85 border border-white/[0.15] px-3 py-2 text-xs text-neutral-300">
          {statusMessage}
        </div>
      )}
    </section>
  );
};
