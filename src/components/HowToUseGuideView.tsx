import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Maximize2,
  X,
} from 'lucide-react';

interface GuideStep {
  step: number;
  title: string;
  caption: string;
  imageSrc: string;
  imageAlt: string;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    step: 1,
    title: 'Tap "Float" in the Top Bar',
    caption:
      'Open Aviator Predict and tap the Float button at the top of the screen to launch the floating overlay window.',
    imageSrc: '/assets/aistudio/IMG_20261211_131604_996_8022c94c.jpg',
    imageAlt: 'Step 1: Tap the Float button in the top bar',
  },
  {
    step: 2,
    title: 'Tap "Auto" on the Floating Screen',
    caption:
      'Once the floating Aviator screen appears, tap Auto so it can automatically scan the game history bar as each round crashes.',
    imageSrc: '/assets/aistudio/IMG_20261211_131606_545_468d3f14.jpg',
    imageAlt: 'Step 2: Tap Auto inside the floating overlay window',
  },
  {
    step: 3,
    title: 'Choose "A single app" & Tap "Start"',
    caption:
      'When Android asks to start recording or casting, select "A single app" and tap Start to continue.',
    imageSrc: '/assets/aistudio/IMG_20261211_131609_121_9a316480.jpg',
    imageAlt: 'Step 3: Choose A single app and tap Start',
  },
  {
    step: 4,
    title: 'Choose Your Game App or Browser',
    caption:
      'Pick the browser (such as Chrome) or app where you play Aviator. Place the floating screen over the game — it will automatically track history and suggest the next approximate odd.',
    imageSrc: '/assets/aistudio/IMG_20261211_131610_819_5d2894fa.jpg',
    imageAlt: 'Step 4: Select Chrome or your Aviator game app',
  },
];

interface HowToUseGuideViewProps {
  overlaySupported: boolean;
  overlayRunning: boolean;
  overlayPermissionGranted: boolean;
  onLaunchFloat: () => void;
  onGoToDashboard: () => void;
}

export const HowToUseGuideView: React.FC<HowToUseGuideViewProps> = ({
  overlaySupported,
  overlayRunning,
  overlayPermissionGranted,
  onLaunchFloat,
  onGoToDashboard,
}) => {
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);

  const activeZoomStep = zoomIndex !== null ? GUIDE_STEPS[zoomIndex] : null;

  return (
    <div className="space-y-6">
      {/* Intro & Quick Action Header */}
      <section className="rounded-2xl bg-black/75 backdrop-blur-md border border-white/[0.15] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-red-400 text-xs font-semibold uppercase tracking-wider">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Best Way to Use the APK</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              4-Step Live Floating Setup
            </h2>
            <p className="text-sm text-neutral-300 leading-relaxed">
              Follow these four steps to connect the floating screen to your Aviator game app or browser. Once active, place the floating window on your game — it tracks round history automatically and updates approximate next-round suggestions in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
            {overlaySupported && (
              <button
                type="button"
                onClick={onLaunchFloat}
                className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span>
                  {overlayRunning
                    ? 'Overlay Active'
                    : !overlayPermissionGranted
                      ? 'Allow Floating Overlay'
                      : 'Start Float Now'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToDashboard}
              className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-black/85 hover:bg-white/[0.06] border border-white/[0.2] text-neutral-200 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
            >
              <span>Open Dashboard</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4 Visual Step Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {GUIDE_STEPS.map((item, idx) => (
          <article
            key={item.step}
            className="rounded-2xl bg-black/75 backdrop-blur-md border border-white/[0.15] overflow-hidden flex flex-col"
          >
            {/* Step Header */}
            <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-white/[0.15] flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 font-mono text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  {item.step}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-white leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-xs text-neutral-300 mt-1 leading-relaxed">
                    {item.caption}
                  </p>
                </div>
              </div>
            </div>

            {/* Screenshot Frame (Tap to Enlarge) */}
            <button
              type="button"
              onClick={() => setZoomIndex(idx)}
              aria-label={`Enlarge Step ${item.step}: ${item.title}`}
              className="relative group bg-black/85 p-3 sm:p-4 flex items-center justify-center flex-1 cursor-pointer focus-visible:outline-none"
            >
              <div className="relative w-full max-w-[300px] mx-auto rounded-xl overflow-hidden border border-white/[0.2] bg-black">
                <img
                  src={item.imageSrc}
                  alt={item.imageAlt}
                  loading="lazy"
                  className="w-full h-auto max-h-[380px] object-contain mx-auto block"
                />
                <div className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/75 border border-white/[0.15] text-[10px] font-medium text-neutral-200 inline-flex items-center gap-1 opacity-90 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="w-3 h-3" />
                  <span>Zoom</span>
                </div>
              </div>
            </button>
          </article>
        ))}
      </section>

      {/* Live Usage Tips: Pink Time & Approximate Analysis Reminder */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-black/75 backdrop-blur-md border border-pink-500/30 p-4 sm:p-5 space-y-2">
          <div className="flex items-center gap-2 text-pink-300 text-xs font-semibold">
            <Clock className="w-4 h-4 shrink-0" />
            <span>Follow &amp; Notice the Pink Time</span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
            Keep an eye on the <span className="font-semibold text-pink-300">Pink Time</span> alert that appears below the Range inside the floating screen. It tracks Pink crash times silently in the background and works most of the time, though not always — treat it as a helpful timing cue rather than a guarantee.
          </p>
        </div>

        <div className="rounded-2xl bg-black/75 backdrop-blur-md border border-amber-500/30 p-4 sm:p-5 space-y-2">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Approximate Analysis Only</span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
            Place the floating screen directly over your Aviator game without blocking the top history bar. It automatically tracks every round and suggests the most probable upcoming color and range — it is an <span className="font-semibold text-white">approximate statistical analysis</span>, not an exact prediction of each round.
          </p>
        </div>
      </section>

      {/* Fullscreen Lightbox Modal for Mobile / Desktop Inspection */}
      {activeZoomStep && zoomIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs flex flex-col justify-between p-4 safe-top safe-bottom"
          onClick={() => setZoomIndex(null)}
        >
          <div
            className="flex items-center justify-between gap-3 max-w-2xl w-full mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <div className="text-xs font-mono text-red-300 tabular-nums">
                Step {activeZoomStep.step} of {GUIDE_STEPS.length}
              </div>
              <div className="text-sm sm:text-base font-semibold text-white truncate">
                {activeZoomStep.title}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setZoomIndex(null)}
              aria-label="Close fullscreen image"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="flex-1 min-h-0 flex items-center justify-center py-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={activeZoomStep.imageSrc}
              alt={activeZoomStep.imageAlt}
              className="max-h-full max-w-full object-contain rounded-xl border border-white/[0.2]"
            />
          </div>

          <div
            className="max-w-2xl w-full mx-auto space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs sm:text-sm text-neutral-300 text-center leading-relaxed">
              {activeZoomStep.caption}
            </p>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  setZoomIndex((zoomIndex - 1 + GUIDE_STEPS.length) % GUIDE_STEPS.length)
                }
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setZoomIndex((zoomIndex + 1) % GUIDE_STEPS.length)}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
