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
  startOrResumeFreeTrial,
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

  const telegram = loadAdminTelegramLink();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTrialTick(getTrialStatus());
    }, 1000);
    return () => window.clearInterval(timer);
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

  const handleStartTrial = () => {
    setErrorMsg(null);
    const res = startOrResumeFreeTrial();
    if (!res.ok || !res.session) {
      setErrorMsg(res.error || '3-hour free trial is no longer available on this device.');
      setTrialTick(getTrialStatus());
      return;
    }
    onAuthenticated(res.session);
  };

  const activeError = errorMsg || expiredNotice;

  return (
    <div className="min-h-[100dvh] bg-[#0B0E14] text-slate-100 flex flex-col justify-center safe-top safe-bottom safe-x px-4 py-8 sm:px-6 lg:px-10">
      <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
        {/* Left Column: Aviator Identity, Telegram Access & Important Notice */}
        <div className="lg:col-span-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            {/* Official Aviator Logo Lockup */}
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-black border border-white/[0.12] overflow-hidden flex items-center justify-center shrink-0">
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
                    className="w-11 h-11 text-rose-500"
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
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 leading-tight">
                  Aviator Predict
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Sequence, Rhythm &amp; Time-Cycle Analysis
                </p>
              </div>
            </div>

            <div className="space-y-2.5 text-sm text-slate-300 leading-relaxed max-w-lg">
              <p>
                Unlock once with the phone-locked password sent by Admin on Telegram. Your
                access stays active automatically until your plan duration ends.
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
                <span>1 Month</span>
                <span aria-hidden="true">·</span>
                <span>3 Months</span>
                <span aria-hidden="true">·</span>
                <span>6 Months</span>
                <span aria-hidden="true">·</span>
                <span>1 Year</span>
                <span aria-hidden="true">·</span>
                <span>3h Free Test</span>
              </div>
            </div>

            {/* Admin Telegram Contact Card */}
            <div className="rounded-2xl bg-[#121722] border border-white/[0.08] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Need an Access Password?
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Message Admin on Telegram with your phone number to receive your code.
                  </p>
                </div>
              </div>
              <a
                href={telegram.url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Send className="w-4 h-4 shrink-0 text-sky-400" />
                <span>Contact Admin on Telegram</span>
                <span className="text-xs font-mono text-sky-300/90 hidden sm:inline">
                  ({telegram.label})
                </span>
              </a>
            </div>
          </div>

          {/* Attention / Honest Statistical Disclaimer */}
          <div className="rounded-2xl bg-[#141118] border border-amber-500/25 p-4 sm:p-5 space-y-2">
            <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Important Attention</span>
            </div>
            <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
              No APK, bot, or hacker can predict the exact odd of each round. Aviator rounds
              are generated by cryptographic servers. Our system only analyzes historical
              sequences, color patterns, and crash times to estimate the most probable
              approximate odd and range.
            </p>
          </div>
        </div>

        {/* Right Column: Phone + Password Login & 3-Hour Free Trial */}
        <div className="lg:col-span-6 flex flex-col justify-center">
          <div className="rounded-2xl bg-[#121722] border border-white/[0.09] p-5 sm:p-7 space-y-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-slate-100">
                <Lock className="w-4 h-4 text-rose-400 shrink-0" />
                <h2 className="text-lg font-bold tracking-tight">Unlock Access</h2>
              </div>
              <p className="text-xs text-slate-400">
                Sign in with your registered phone number and password. One-time login until
                expiry.
              </p>
            </div>

            {activeError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed"
              >
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{activeError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="login-phone"
                  className="block text-xs font-medium text-slate-300"
                >
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                    className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-rose-400/70 focus:outline-none text-sm font-mono text-slate-100 placeholder:text-slate-600 tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-300"
                >
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                    className="w-full h-12 pl-10 pr-12 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-rose-400/70 focus:outline-none text-sm font-mono text-slate-100 placeholder:text-slate-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 cursor-pointer"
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
                className="w-full h-12 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-[0.99] text-white text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>Unlock App</span>
              </button>
            </form>

            {/* Hairline Divider */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-white/[0.08]" />
              <span className="text-xs text-slate-500">or try before unlocking</span>
              <div className="flex-1 h-px bg-white/[0.08]" />
            </div>

            {/* 3-Hour Free Trial Block */}
            <div className="space-y-2.5">
              {trialTick.state === 'expired' ? (
                <div className="w-full min-h-[46px] px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs text-slate-400 flex items-center justify-center gap-2 text-center">
                  <Clock className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    3-Hour Free Trial finished. Message Admin on Telegram to unlock.
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleStartTrial}
                  className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0B0E14] hover:bg-white/[0.05] border border-emerald-500/35 text-emerald-300 text-sm font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Clock className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>
                    {trialTick.state === 'active'
                      ? `Resume Free Trial (${formatRemainingDuration(trialTick.remainingMs)})`
                      : 'Start 3-Hour Free Trial'}
                  </span>
                </button>
              )}
              <p className="text-[11px] text-slate-500 text-center leading-relaxed">
                Test how closely the analysis estimates upcoming rounds for 3 hours. After 3
                hours, the app logs out automatically.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
