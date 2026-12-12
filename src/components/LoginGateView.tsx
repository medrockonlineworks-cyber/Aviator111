import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  AccessSession,
  formatRemainingDuration,
  getTrialStatus,
  loadAdminTelegramLink,
  startOrResumeFreeTrialAsync,
  syncAccessVaultFromIndexedDb,
  verifyLoginCredentials,
} from '../lib/accessControl';

interface LoginGateViewProps {
  onAuthenticated: (session: AccessSession) => void;
  expiredNotice: string | null;
}

export const LoginGateView: React.FC<LoginGateViewProps> = ({
  onAuthenticated,
  expiredNotice,
}) => {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logoBroken, setLogoBroken] = useState(false);
  const [trialTick, setTrialTick] = useState(() => getTrialStatus());
  const [trialChecking, setTrialChecking] = useState(false);

  const telegram = loadAdminTelegramLink();

  useEffect(() => {
    let active = true;
    void syncAccessVaultFromIndexedDb().then(() => {
      if (active) setTrialTick(getTrialStatus());
    });
    const timer = window.setInterval(() => {
      setTrialTick(getTrialStatus());
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = verifyLoginCredentials(phone, password);
    if (!res.ok || !res.session) {
      setErrorMsg(res.error || 'Unable to verify credentials.');
      return;
    }
    onAuthenticated(res.session);
  };

  const handleStartTrial = async () => {
    if (trialChecking) return;
    setErrorMsg(null);
    setTrialChecking(true);
    try {
      const res = await startOrResumeFreeTrialAsync();
      setTrialTick(getTrialStatus());
      if (!res.ok || !res.session) {
        setErrorMsg(
          res.error || 'Free trial can only be used once per device.'
        );
        return;
      }
      onAuthenticated(res.session);
    } finally {
      setTrialChecking(false);
    }
  };

  const activeError = errorMsg || expiredNotice;
  const planTiers = ['1 Month', '3 Months', '6 Months', '1 Year', '12h Free Test'];

  return (
    <div className="relative min-h-[100dvh] bg-black text-white overflow-x-hidden safe-top safe-bottom safe-x flex flex-col justify-center">
      {/* Single Aviator Background Image — clearly visible behind translucent black glass */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none overflow-hidden"
      >
        <img
          src="/assets/aistudio/322ceaa69a98cbb3fccddfbb4012052b_08b8d908.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover object-center opacity-95"
        />
        {/* Measured scrim: high legibility at top/bottom, open smoky red plane window in center */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/30 to-black/80" />
      </div>

      {/* Main Content Container (20px+ mobile outer padding independent of safe-area insets) */}
      <main className="relative z-10 w-full max-w-5xl mx-auto px-5 py-7 sm:px-8 sm:py-10 lg:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          {/* 1. Brand Header & Plan Summary */}
          <header className="lg:col-span-6 lg:col-start-1 lg:row-start-1 space-y-4">
            <div className="flex items-center gap-3.5 sm:gap-4">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-black/85 border border-red-500/50 shadow-[0_0_24px_rgba(220,38,38,0.18)] overflow-hidden flex items-center justify-center shrink-0">
                {!logoBroken ? (
                  <img
                    src="/icons/icon-192.png"
                    alt="Aviator Predict official logo"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <svg
                    viewBox="0 0 64 64"
                    className="w-9 h-9 text-red-600"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M8 38L54 14L40 46L29 37L20 44L22 33L8 38Z"
                      fill="currentColor"
                    />
                  </svg>
                )}
              </div>
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
                  Aviator Predict
                </h1>
                <p className="text-xs sm:text-sm text-red-400 mt-1 font-medium">
                  Sequence, Rhythm &amp; Time-Cycle Analysis
                </p>
              </div>
            </div>

            <p className="text-sm text-white/85 leading-relaxed max-w-lg">
              Unlock once with the phone-locked password from Admin on Telegram. Your access
              remains active until your plan duration ends.
            </p>

            {/* Unboxed duration metadata with clean non-dangling separators */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-white/90 tabular-nums">
              {planTiers.map((tier, idx) => (
                <span key={tier} className="inline-flex items-center gap-2.5 whitespace-nowrap">
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-red-400 font-bold">
                      ·
                    </span>
                  )}
                  <span>{tier}</span>
                </span>
              ))}
            </div>
          </header>

          {/* 2. Primary Focal Anchor: Unlock Access & 3-Hour Free Trial */}
          <section
            aria-label="Account Unlock"
            className="lg:col-span-6 lg:col-start-7 lg:row-start-1 lg:row-span-2 lg:self-center"
          >
            <div className="rounded-2xl bg-black/65 backdrop-blur-md border border-white/15 p-5 sm:p-7 space-y-5 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-white">
                  <Lock className="w-4 h-4 text-red-400 shrink-0" />
                  <h2 className="text-lg font-bold tracking-tight">Unlock Access</h2>
                </div>
                <p className="text-xs text-white/90 leading-relaxed">
                  Sign in with your phone number and password. One-time login until expiry.
                </p>
              </div>

              {activeError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-600/20 border border-red-500/50 px-4 py-3 flex items-start gap-2.5 text-xs text-white leading-relaxed"
                >
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{activeError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="login-phone"
                    className="block text-xs font-medium text-white/90"
                  >
                    Phone Number
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="09XXXXXXXX"
                      className="w-full h-12 pl-10 pr-4 rounded-xl bg-black/70 border border-white/20 focus:border-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/35 text-sm font-mono text-white placeholder:text-white/55 tabular-nums transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-white/90"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="Enter password from Admin"
                      className="w-full h-12 pl-10 pr-12 rounded-xl bg-black/70 border border-white/20 focus:border-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/35 text-sm font-mono text-white placeholder:text-white/55 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-white/85 hover:text-white cursor-pointer transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full h-12 px-5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.99] text-white text-sm font-semibold shadow-lg shadow-red-600/20 transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <span>Unlock App</span>
                </button>
              </form>

              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-white/15" />
                <span className="text-xs text-white/85 whitespace-nowrap">
                  or try before unlocking
                </span>
                <div className="flex-1 h-px bg-white/15" />
              </div>

              <div className="space-y-2.5">
                {trialTick.state === 'expired' ? (
                  <div className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-black/60 border border-white/15 text-xs text-white/80 flex items-center justify-center gap-2 text-center">
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      12-Hour Free Trial finished. Message Admin on Telegram to unlock.
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={trialChecking}
                    onClick={() => {
                      void handleStartTrial();
                    }}
                    className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-black/60 hover:bg-white/10 active:scale-[0.99] disabled:opacity-60 border border-white/25 text-white text-sm font-semibold transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    <Clock className="w-4 h-4 shrink-0 text-sky-400" />
                    <span>
                      {trialChecking
                        ? 'Checking device eligibility...'
                        : trialTick.state === 'active'
                          ? `Resume Free Trial (${formatRemainingDuration(trialTick.remainingMs)})`
                          : 'Start 12-Hour Free Trial'}
                    </span>
                  </button>
                )}
                <p className="text-xs text-white/85 text-center leading-relaxed">
                  Test how closely the analysis estimates upcoming rounds for 12 hours before
                  automatic logout.
                </p>
              </div>
            </div>
          </section>

          {/* 3. Unified Supporting Panel: Admin Telegram & Important Attention */}
          <section
            aria-label="Admin Contact and Statistical Notice"
            className="lg:col-span-6 lg:col-start-1 lg:row-start-2"
          >
            <div className="rounded-2xl bg-black/65 backdrop-blur-md border border-white/15 divide-y divide-white/10 shadow-[0_16px_44px_rgba(0,0,0,0.5)]">
              <div className="p-5 space-y-3.5">
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-white">
                    Need an Access Password?
                  </h2>
                  <p className="text-xs text-white/90 leading-relaxed">
                    Message Admin (<span className="font-mono text-white">{telegram.label}</span>) on Telegram with your phone number to receive your code.
                  </p>
                </div>
                <a
                  href={telegram.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 active:scale-[0.99] border border-white/25 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Send className="w-4 h-4 shrink-0 text-sky-400" />
                  <span>Contact Admin on Telegram</span>
                </a>
              </div>

              <div className="p-5 space-y-2">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Important Attention</span>
                </div>
                <p className="text-xs text-white/80 leading-relaxed">
                  No APK, bot, or hacker can predict the exact odd of each round. Aviator
                  rounds are generated by cryptographic servers. Our system only analyzes
                  historical sequences, color patterns, and crash times to estimate the most
                  probable approximate odd and range.
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
