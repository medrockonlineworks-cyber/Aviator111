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
    title: 'First, Log In Using the Free Trial',
    caption:
      'Open Aviator Predict and tap "Start 12-Hour Free Trial" on the login screen (or unlock with your Admin password) to enter the app.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_031_6fba2299.jpg',
    imageAlt: 'Step 1: Tap Start 12-Hour Free Trial on the login screen',
  },
  {
    step: 2,
    title: 'Tap "Allow Overlay" in the Top Bar',
    caption:
      'Once inside the dashboard, tap the amber "Allow Overlay" button at the top to open Android overlay permission settings.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_419_1139dfdc.jpg',
    imageAlt: 'Step 2: Tap Allow Overlay in the top bar',
  },
  {
    step: 3,
    title: 'Turn On "Allow display over other apps"',
    caption:
      'Switch on the toggle for Aviator Predict so the floating window can stay visible on top of your Aviator game.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_012_5cffede3.jpg',
    imageAlt: 'Step 3: Toggle Allow display over other apps ON',
  },
  {
    step: 4,
    title: 'Click "Float" in the Top Bar',
    caption:
      'Return to the app and tap the "Float" button in the top header to launch the floating Aviator overlay screen.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_558_ec0c4ec2.jpg',
    imageAlt: 'Step 4: Click the Float button in the top bar',
  },
  {
    step: 5,
    title: 'Click "Auto" on the Floating Screen',
    caption:
      'Tap the "Auto" button inside the floating window so the app can automatically scan new crash results as they appear.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_281_c85cb65b.jpg',
    imageAlt: 'Step 5: Click Auto on the floating screen',
  },
  {
    step: 6,
    title: 'Choose "A single app" & Tap "Start"',
    caption:
      'When Android prompts you to start recording or casting, make sure "A single app" is selected and tap "Start".',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_516_a039dcbb.jpg',
    imageAlt: 'Step 6: Choose A single app and tap Start',
  },
  {
    step: 7,
    title: 'Choose the App or Browser Where You Play',
    caption:
      'Pick the browser (such as Chrome) or betting app where you play Aviator so Auto-Record only watches your game screen.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_646_387f00e4.jpg',
    imageAlt: 'Step 7: Select Chrome or your Aviator game app',
  },
  {
    step: 8,
    title: 'Place the Floating Screen on Your Aviator Game',
    caption:
      'Keep the floating screen positioned on the game without covering the top history strip. It automatically tracks history and suggests approximate upcoming odds.',
    imageSrc: '/assets/aistudio/IMG_20261211_152646_121_11ae60b4.jpg',
    imageAlt: 'Step 8: Floating screen running Auto mode over the Aviator game',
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
              <span>How to Use This APK Best</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              Complete 8-Step Setup &amp; Live Floating Guide
            </h2>
            <p className="text-sm text-neutral-300 leading-relaxed">
              Log in with the free trial, allow overlay permissions, tap Float then Auto, choose a single app (your game app or browser), and place the floating screen over Aviator. It automatically tracks round history and suggests approximate future results in real time.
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

      {/* 8 Visual Step Cards */}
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
            Make sure to follow and notice the <span className="font-semibold text-pink-300">Pink Time</span> cue that appears inside the floating screen. It does not hit every single time, but it works well as a real-time timing guide when Pink cycles line up.
          </p>
        </div>

        <div className="rounded-2xl bg-black/75 backdrop-blur-md border border-amber-500/30 p-4 sm:p-5 space-y-2">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Approximate Analysis — Not Exact Prediction</span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
            Place the floating screen on your Aviator game without blocking the top multiplier row. It automatically reads round history and suggests upcoming odds as an <span className="font-semibold text-white">approximate statistical analysis</span>, not an exact prediction.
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
