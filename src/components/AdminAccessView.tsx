import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Phone,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AccessSession,
  IssuedLicenseRecord,
  LICENSE_PLANS,
  LicensePlanId,
  deleteIssuedLicense,
  formatRemainingDuration,
  generateCustomerPassword,
  inspectCustomerPassword,
  isVerifiedAdminSession,
  loadAdminTelegramLink,
  loadIssuedLicenses,
  saveAdminTelegramLink,
  saveIssuedLicense,
} from '../lib/accessControl';

function formatExpiryDate(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

interface AdminAccessViewProps {
  session: AccessSession | null;
}

export const AdminAccessView: React.FC<AdminAccessViewProps> = ({ session }) => {
  const isVerifiedAdmin = isVerifiedAdminSession(session);
  const [customerPhone, setCustomerPhone] = useState('');
  const [planId, setPlanId] = useState<LicensePlanId>('1M');
  const [genError, setGenError] = useState<string | null>(null);
  const [latestLicense, setLatestLicense] = useState<IssuedLicenseRecord | null>(null);
  const [issuedList, setIssuedList] = useState<IssuedLicenseRecord[]>(() =>
    isVerifiedAdmin ? loadIssuedLicenses() : []
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Verify existing password state
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyPass, setVerifyPass] = useState('');
  const [verifyResult, setVerifyResult] = useState<ReturnType<
    typeof inspectCustomerPassword
  > | null>(null);

  // Admin Telegram link state
  const [telegramInput, setTelegramInput] = useState(() => loadAdminTelegramLink().url);
  const [telegramSavedMsg, setTelegramSavedMsg] = useState<string | null>(null);
  const [telegramError, setTelegramError] = useState<string | null>(null);

  if (!isVerifiedAdmin) {
    return null;
  }

  const copyText = async (text: string, id: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const buildTelegramShareMessage = (lic: IssuedLicenseRecord): string =>
    [
      'Aviator Predict Access Password',
      `Phone: ${lic.phone}`,
      `Password: ${lic.password}`,
      `Plan: ${lic.planLabel}`,
      `Valid Until: ${formatExpiryDate(lic.expiresAtMs)}`,
      '',
      'Open Aviator Predict APK, enter your phone number and this password once to unlock.',
    ].join('\n');

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setGenError(null);
    try {
      const record = generateCustomerPassword(customerPhone, planId);
      setLatestLicense(record);
      setIssuedList(saveIssuedLicense(record));
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Unable to generate customer password.'
      );
    }
  };

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyResult(inspectCustomerPassword(verifyPhone, verifyPass));
  };

  const handleSaveTelegram = (e: React.FormEvent) => {
    e.preventDefault();
    setTelegramError(null);
    setTelegramSavedMsg(null);
    const saved = saveAdminTelegramLink(telegramInput);
    if (!saved) {
      setTelegramError(
        'Enter a valid Telegram link (e.g. https://t.me/+251951560276 or @username).'
      );
      return;
    }
    setTelegramInput(saved.url);
    setTelegramSavedMsg(`Saved Login Page Telegram link: ${saved.label}`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-50">
          Admin Customer Password Generator
        </h2>
        <p className="text-xs sm:text-sm text-slate-400">
          Generate phone-locked, time-limited passwords for customers. Each code only unlocks
          the APK for that exact phone number and expires automatically.
        </p>
      </div>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Generator Card */}
        <div className="xl:col-span-7 rounded-2xl bg-[#121722] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Create Customer Password</span>
          </div>

          <form onSubmit={handleGenerate} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-customer-phone"
                className="block text-xs font-medium text-slate-300"
              >
                Customer Phone Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="admin-customer-phone"
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => {
                    setCustomerPhone(e.target.value);
                    if (genError) setGenError(null);
                  }}
                  placeholder="09XXXXXXXX or +2519XXXXXXXX"
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-emerald-400/70 focus:outline-none text-sm font-mono text-slate-100 placeholder:text-slate-600 tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">
                Access Duration
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {LICENSE_PLANS.map((plan) => {
                  const active = planId === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setPlanId(plan.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                          : 'bg-[#0B0E14] border-white/[0.08] text-slate-400 hover:text-slate-200 hover:border-white/[0.18]'
                      }`}
                    >
                      {plan.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {genError && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
                {genError}
              </div>
            )}

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Generate Phone-Locked Password
            </button>
          </form>

          {/* Latest Generated Password Output */}
          {latestLicense && (
            <div className="pt-4 border-t border-white/[0.08] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  Locked to{' '}
                  <strong className="font-mono text-slate-100 tabular-nums">
                    {latestLicense.phone}
                  </strong>
                </span>
                <span className="font-mono tabular-nums text-emerald-300">
                  {latestLicense.planLabel} · Expires {formatExpiryDate(latestLicense.expiresAtMs)}
                </span>
              </div>

              <div className="rounded-xl bg-[#0B0E14] border border-emerald-500/35 px-4 py-3.5 flex items-center justify-between gap-3">
                <code className="text-base sm:text-lg font-mono font-bold tracking-wider text-emerald-300 break-all tabular-nums">
                  {latestLicense.password}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(latestLicense.password, 'latest-code')}
                  className="min-h-[40px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'latest-code' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(buildTelegramShareMessage(latestLicense), 'latest-msg')
                  }
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'latest-msg' ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Telegram Message Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-400" />
                      <span>Copy Full Telegram Message</span>
                    </>
                  )}
                </button>

                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(
                    latestLicense.password
                  )}&text=${encodeURIComponent(buildTelegramShareMessage(latestLicense))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-200 inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Send className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Send via Telegram</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Verifier & Telegram Settings */}
        <div className="xl:col-span-5 space-y-6">
          {/* Verify Password Card */}
          <div className="rounded-2xl bg-[#121722] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Verify Customer Password</span>
            </div>

            <form onSubmit={handleVerify} className="space-y-3">
              <input
                type="tel"
                value={verifyPhone}
                onChange={(e) => setVerifyPhone(e.target.value)}
                placeholder="Customer phone (09XXXXXXXX)"
                className="w-full h-10 px-3.5 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-sky-400/70 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-600 tabular-nums"
              />
              <input
                type="text"
                value={verifyPass}
                onChange={(e) => setVerifyPass(e.target.value)}
                placeholder="AVP-1M-XXXXXX-XXXXXXXX"
                className="w-full h-10 px-3.5 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-sky-400/70 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-600"
              />
              <button
                type="submit"
                className="w-full h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
              >
                Check Validity
              </button>
            </form>

            {verifyResult && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                  verifyResult.valid
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                }`}
              >
                {verifyResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  {verifyResult.valid && verifyResult.expiresAtMs ? (
                    <>
                      <div className="font-semibold">
                        Valid · {verifyResult.planLabel} (
                        {formatRemainingDuration(verifyResult.expiresAtMs - Date.now())})
                      </div>
                      <div className="text-[11px] font-mono opacity-85">
                        Phone {verifyResult.phone} · Expires{' '}
                        {formatExpiryDate(verifyResult.expiresAtMs)}
                      </div>
                    </>
                  ) : (
                    <span>{verifyResult.error}</span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Admin Telegram Contact Settings */}
          <div className="rounded-2xl bg-[#121722] border border-white/[0.08] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Send className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Login Page Telegram Link</span>
            </div>
            <p className="text-xs text-slate-400">
              Set your Telegram username or phone link shown on the login screen.
            </p>
            <form onSubmit={handleSaveTelegram} className="space-y-2.5">
              <input
                type="text"
                value={telegramInput}
                onChange={(e) => {
                  setTelegramInput(e.target.value);
                  setTelegramError(null);
                  setTelegramSavedMsg(null);
                }}
                placeholder="https://t.me/+251951560276 or @yourhandle"
                className="w-full h-10 px-3.5 rounded-xl bg-[#0B0E14] border border-white/[0.12] focus:border-sky-400/70 focus:outline-none text-xs font-mono text-slate-100 placeholder:text-slate-600"
              />
              <button
                type="submit"
                className="w-full h-10 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                Save Telegram Link
              </button>
            </form>
            {telegramError && (
              <p className="text-xs text-rose-300">{telegramError}</p>
            )}
            {telegramSavedMsg && (
              <p className="text-xs text-emerald-300">{telegramSavedMsg}</p>
            )}
          </div>
        </div>
      </div>

      {/* Issued Passwords Log */}
      <div className="rounded-2xl bg-[#121722] border border-white/[0.08] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Generated Customer Passwords
          </h3>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {issuedList.length} saved
          </span>
        </div>

        {issuedList.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No customer passwords generated on this device yet.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {issuedList.map((item) => {
              const expired = Date.now() >= item.expiresAtMs;
              return (
                <div
                  key={item.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-semibold text-slate-100 tabular-nums">
                        {item.phone}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-300">{item.planLabel}</span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          expired ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {expired
                          ? 'Expired'
                          : formatRemainingDuration(item.expiresAtMs - Date.now())}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-sky-300 break-all tabular-nums">
                      {item.password}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Expires {formatExpiryDate(item.expiresAtMs)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyText(item.password, item.id)}
                      className="min-h-[38px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedList(deleteIssuedLicense(item.id))}
                      aria-label={`Remove license record for ${item.phone}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
