import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { DepositRequest } from '../../types/index.ts';
import { formatQuickCodeDisplay } from '../../utils/quickCode.ts';
import {
  ArrowLeft,
  Copy,
  Check,
  CheckCircle2,
  Upload,
  ArrowRight,
  ChevronRight,
  AlertTriangle,
  Clock,
  FileText,
  RefreshCw,
  X,
  Info,
  Volume2,
  VolumeX,
  Headphones,
} from 'lucide-react';

import { PageTransitionLoader } from '../Common/PageTransitionLoader.tsx';
import { compressImageFile } from '../../utils/imageCompressor.ts';
import { voiceGuide, VOICE_GUIDE_TEXT, stopAllVoiceAdvice } from '../../utils/voiceGuide.ts';
import { sendCodePurchasedDeviceNotification } from '../../utils/deviceNotifications.ts';
import { isFirestoreQuotaExhausted } from '../../services/firebase.ts';

interface QuickCodePageProps {
  onBack: () => void;
  onGoToWithdraw?: () => void;
}

interface Plan {
  id: string;
  name: string;
  amount: number;
  withdrawals: number;
}

export const QuickCodePage: React.FC<QuickCodePageProps> = ({ onBack, onGoToWithdraw }) => {
  const {
    user,
    formatNaira,
    companyAccount,
    isCompanyAccountLoading,
    refreshCompanyAccount,
    submitDepositRequest,
    depositRequests,
    refreshAllUsers,
    appPricing,
  } = useAuth();
  const { isLight } = useTheme();

  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [step, setStep] = useState<'select' | 'payment' | 'success'>('select');
  const [copied, setCopied] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [completedReq, setCompletedReq] = useState<DepositRequest | null>(null);

  const [hasVerifiedLiveAccount, setHasVerifiedLiveAccount] = useState(false);
  const [isVerifyingLiveAccount, setIsVerifyingLiveAccount] = useState(true);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isCompanyAccountSet = !!(
    companyAccount &&
    companyAccount.isConfigured !== false &&
    companyAccount.accountNumber?.trim() &&
    companyAccount.bankName?.trim()
  );

  const verifyLiveCompanyAccount = React.useCallback(async (silent = false): Promise<boolean> => {
    if (isMountedRef.current && !silent) {
      setIsVerifyingLiveAccount(true);
    }
    try {
      const liveAcc = await refreshCompanyAccount(true);
      if (!isMountedRef.current) return false;
      const verified = liveAcc !== null;
      if (!silent || verified) {
        setHasVerifiedLiveAccount(verified);
      }
      return verified;
    } catch {
      if (isMountedRef.current && !silent) {
        setHasVerifiedLiveAccount(false);
      }
      return false;
    } finally {
      if (isMountedRef.current && !silent) {
        setIsVerifyingLiveAccount(false);
      }
    }
  }, [refreshCompanyAccount]);

  // Always read the latest company account saved on the Admin Dashboard when opening Quick Code
  React.useEffect(() => {
    verifyLiveCompanyAccount(false);
  }, [verifyLiveCompanyAccount]);

  // Silently re-check live account if user returns to the payment screen before uploading a receipt
  React.useEffect(() => {
    if (step !== 'payment' || selectedFile || receiptUrl || isUploading) return;
    const handleFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      verifyLiveCompanyAccount(true);
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [step, selectedFile, receiptUrl, isUploading, verifyLiveCompanyAccount]);

  const plans: Plan[] = [
    { id: '1', name: '1 Withdrawal Plan', amount: appPricing?.quickCodePlan1 ?? 7800, withdrawals: 1 },
    { id: '2', name: '3 Withdrawals Plan', amount: appPricing?.quickCodePlan2 ?? 10300, withdrawals: 3 },
    { id: '4', name: 'Unlimited Withdrawal Plan', amount: appPricing?.quickCodePlanUnlimited ?? 70000, withdrawals: 999 },
  ];

  // Check if user has an active pending request for quick code
  const pendingQuickCodeReq = depositRequests.find(
    (r) => r.userId === user?.id && r.requestType === 'quickcode' && r.status === 'pending'
  );

  const hasPurchasedOrPendingCode =
    !!pendingQuickCodeReq ||
    (Array.isArray(user?.quickCodes) && user.quickCodes.length > 0) ||
    depositRequests.some(
      (r) => r.userId === user?.id && r.requestType === 'quickcode' && r.status === 'approved'
    );

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopied(field);
    setTimeout(() => setCopied(null), 2000);
  };

  const [isPlanLoading, setIsPlanLoading] = useState(false);
  const [loadingPlanTitle, setLoadingPlanTitle] = useState('');
  const [isVoicePlaying, setIsVoicePlaying] = useState(false);

  // Subscribe to voice guide playback state & stop when leaving page
  React.useEffect(() => {
    const unsub = voiceGuide.subscribe((state) => {
      setIsVoicePlaying(state.isPlaying);
    });
    return () => {
      unsub();
      voiceGuide.stop();
      stopAllVoiceAdvice();
    };
  }, []);

  const handleSelectPlan = async (plan: Plan) => {
    if (pendingQuickCodeReq) return;
    // Play female voice explanation on plan selection only if user hasn't purchased or submitted a pending code
    if (!hasPurchasedOrPendingCode) {
      voiceGuide.play();
    }
    setLoadingPlanTitle(plan.name);
    setIsPlanLoading(true);
    setHasVerifiedLiveAccount(false);

    // Always read the latest company account saved on the Admin Dashboard BEFORE showing payment details
    await Promise.all([
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
      verifyLiveCompanyAccount(),
    ]);

    if (!isMountedRef.current) return;
    setSelectedPlan(plan);
    setSelectedFile(null);
    setReceiptUrl('');
    setStep('payment');
    setIsPlanLoading(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);

      try {
        const compressed = await compressImageFile(file, 800, 0.7);
        setReceiptUrl(compressed);
      } catch {
        // Fallback
      }
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setReceiptUrl('');
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !receiptUrl) return;
    if (!selectedPlan) return;

    setIsUploading(true);
    const fileName = selectedFile ? selectedFile.name : 'QuickCode_Payment_Receipt.png';

    let finalReceiptUrl = receiptUrl;
    if (!finalReceiptUrl && selectedFile) {
      try {
        finalReceiptUrl = await compressImageFile(selectedFile, 700, 0.65);
        setReceiptUrl(finalReceiptUrl);
      } catch {
        // Fallback if compression fails
      }
    }

    const req = submitDepositRequest(
      selectedPlan.amount,
      fileName,
      'quickcode',
      selectedPlan.name,
      selectedPlan.withdrawals,
      finalReceiptUrl
    );

    if (!req) {
      setIsUploading(false);
      return;
    }

    // Immediately stop any quick code purchase voice once they submit a code purchase
    voiceGuide.stop();
    stopAllVoiceAdvice();

    setTimeout(() => {
      setIsUploading(false);
      setCompletedReq(req);
      setStep('success');

      // Send device notification: Quick Code is successfully purchased
      sendCodePurchasedDeviceNotification(
        req.generatedCode ? formatQuickCodeDisplay(req.generatedCode) : undefined,
        selectedPlan?.name
      ).catch(console.warn);
    }, 1000);
  };

  const handleRefreshStatus = async () => {
    setIsRefreshing(true);
    await refreshAllUsers();
    setTimeout(() => {
      setIsRefreshing(false);
    }, 600);
  };

  return (
    <div className="min-h-screen pb-16 space-y-4 animate-in fade-in duration-200">
      {/* 3-Second Plan Loading Modal with Voice Notice */}
      <PageTransitionLoader
        isLoading={isPlanLoading}
        targetTitle={loadingPlanTitle}
        durationMs={3000}
        showVoiceNotice={true}
      />

      {/* Top Header */}
      <div className={`flex items-center gap-3 pt-2 pb-3 border-b ${isLight ? 'border-slate-200' : 'border-stone-800'}`}>
        <button
          type="button"
          onClick={() => {
            if (step === 'payment') setStep('select');
            else onBack();
          }}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isLight
              ? 'bg-white border border-slate-200 text-slate-700 hover:text-slate-900 shadow-sm hover:border-amber-400'
              : 'bg-[#16171d] border border-stone-800 text-stone-300 hover:text-white hover:border-amber-500/50'
          }`}
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className={`text-lg font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
            {step === 'select' && !pendingQuickCodeReq ? 'Buy Quick Code' : 'Quick Code'}
          </h1>
          <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>
            {pendingQuickCodeReq
              ? 'Payment under review'
              : step === 'select'
              ? 'Choose a plan below to get your withdrawal code'
              : step === 'payment'
              ? 'Make payment & upload receipt'
              : 'Payment submitted'}
          </p>
        </div>
      </div>

      {/* ================= 1. PENDING REVIEW AWAITING RESPONSE VIEW ================= */}
      {step !== 'success' && pendingQuickCodeReq ? (
        <div className="space-y-4 animate-in fade-in">
          {/* Pending Hero Card */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1a1712] via-[#241c12] to-[#17140f] border-2 border-amber-500/60 p-6 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-full bg-amber-500/15 border-2 border-amber-500/50 flex items-center justify-center text-amber-400 animate-pulse">
              <Clock className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] uppercase font-black tracking-widest text-amber-400 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                PENDING REVIEW AWAITING RESPONSE
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                Payment Under Review
              </h2>
              <p className="text-xs text-stone-300 max-w-sm mx-auto leading-relaxed">
                You have an active Quick Code payment receipt under company review awaiting company approval. A new code cannot be purchased until this pending payment has been attended to.
              </p>
            </div>

            {/* Request Summary Box */}
            <div className="p-4 rounded-2xl bg-[#121319] border border-amber-500/30 space-y-2.5 text-xs text-left">
              <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                <span className="text-stone-400">Requested Plan</span>
                <span className="font-bold text-amber-300">
                  {pendingQuickCodeReq.planName || 'Withdrawal Plan'}
                </span>
              </div>

              <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                <span className="text-stone-400">Amount Paid</span>
                <span className="font-mono font-extrabold text-white text-sm">
                  {formatNaira(pendingQuickCodeReq.amount)}
                </span>
              </div>

              <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                <span className="text-stone-400">Reference Number</span>
                <div className="flex items-center gap-1">
                  <span className="font-mono font-bold text-amber-400">
                    {pendingQuickCodeReq.reference}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(pendingQuickCodeReq.reference, 'ref_pend')}
                    className="p-1 rounded text-stone-400 hover:text-white"
                  >
                    {copied === 'ref_pend' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                <span className="text-stone-400">Submitted Time</span>
                <span className="text-stone-300 font-mono text-[11px]">
                  {new Date(pendingQuickCodeReq.submittedAt).toLocaleDateString()} • {new Date(pendingQuickCodeReq.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <span className="text-stone-400">Uploaded Receipt</span>
                <span className="text-stone-300 font-medium truncate max-w-[180px] flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  {pendingQuickCodeReq.receiptName}
                </span>
              </div>

              {/* Receipt Preview if available */}
              {pendingQuickCodeReq.receiptUrl && (
                <div className="pt-2">
                  <div className="w-full max-h-36 rounded-xl overflow-hidden border border-stone-800 bg-black/40 flex items-center justify-center">
                    <img
                      src={pendingQuickCodeReq.receiptUrl}
                      alt="Uploaded Receipt Preview"
                      className="max-h-36 w-auto object-contain"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Explanatory Notice */}
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-left text-xs text-amber-200/90 flex gap-2.5 items-start">
              <Info className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="leading-relaxed text-[11px]">
                Our verification team processes submissions rapidly. As soon as the company reviewer approves your receipt, your Quick Code will be automatically issued and activated on your dashboard.
              </p>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleRefreshStatus}
                disabled={isRefreshing}
                className="w-full py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-extrabold text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Checking Approval Status...' : 'Check Approval Status'}</span>
              </button>

              <button
                type="button"
                onClick={onBack}
                className="w-full py-3 rounded-xl bg-[#171822] hover:bg-stone-800 text-stone-300 hover:text-white border border-stone-800 font-bold text-xs transition-colors cursor-pointer"
              >
                Back to Dashboard
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ================= 2. NORMAL QUICK CODE PURCHASE FLOW ================= */
        <div className="space-y-4">
          {/* STEP 1: Select Plan — Basic, Clean & Simple */}
          {step === 'select' && (
            <div className="space-y-5">
              {/* Active Quick Codes (shown cleanly if user already has one) */}
              {user?.quickCodes && user.quickCodes.length > 0 && (
                <div
                  className={`rounded-2xl border overflow-hidden ${
                    isLight
                      ? 'bg-white border-slate-200/90 shadow-xs'
                      : 'bg-[#13141a] border-stone-800'
                  }`}
                >
                  <div
                    className={`px-4 py-2.5 border-b flex items-center justify-between text-xs ${
                      isLight ? 'border-slate-100 text-slate-600' : 'border-stone-800/80 text-stone-400'
                    }`}
                  >
                    <span className={`font-semibold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      Your Active Quick Code{user.quickCodes.length > 1 ? 's' : ''}
                    </span>
                    <span className="text-[11px]">Min. withdrawal ₦100,000</span>
                  </div>

                  <div className={`divide-y ${isLight ? 'divide-slate-100' : 'divide-stone-800/80'}`}>
                    {user.quickCodes.map((item, idx) => {
                      const isStr = typeof item === 'string';
                      const code = formatQuickCodeDisplay(isStr ? item : item.code);
                      const planName = isStr ? 'Quick Code' : item.planName;
                      const left = isStr ? 1 : item.withdrawalsLeft;
                      const isUnlimited =
                        !isStr &&
                        (item.withdrawalsLeft >= 999 ||
                          item.planName?.toLowerCase().includes('unlimited'));

                      return (
                        <div
                          key={idx}
                          className="px-4 py-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span
                              className={`text-lg font-bold tracking-[0.12em] block font-mono tabular-nums ${
                                isLight ? 'text-slate-950' : 'text-white'
                              }`}
                            >
                              {code}
                            </span>
                            <div
                              className={`flex items-center gap-1.5 mt-0.5 text-[11px] ${
                                isLight ? 'text-slate-500' : 'text-stone-400'
                              }`}
                            >
                              <span className="truncate">{planName}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`whitespace-nowrap font-medium ${
                                  isLight ? 'text-emerald-600' : 'text-emerald-400'
                                }`}
                              >
                                {isUnlimited
                                  ? 'Unlimited uses'
                                  : `${left} withdrawal${left > 1 ? 's' : ''} left`}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => copyToClipboard(code, `page_qc_${idx}`)}
                              className={`h-9 px-3 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                copied === `page_qc_${idx}`
                                  ? 'bg-emerald-600 text-white'
                                  : isLight
                                  ? 'bg-slate-900 hover:bg-slate-800 text-white'
                                  : 'bg-white hover:bg-stone-200 text-black'
                              }`}
                            >
                              {copied === `page_qc_${idx}` ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copied === `page_qc_${idx}` ? 'Copied' : 'Copy'}</span>
                            </button>

                            {onGoToWithdraw && (
                              <button
                                type="button"
                                onClick={onGoToWithdraw}
                                className={`h-9 px-3 rounded-xl font-semibold text-xs flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                                  isLight
                                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                    : 'bg-stone-800 hover:bg-stone-700 text-stone-100'
                                }`}
                              >
                                <span>Withdraw</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Notice if Company Account is loading or not configured */}
              {!isCompanyAccountSet && (() => {
                const quotaLimitHit = !isCompanyAccountLoading && isFirestoreQuotaExhausted();
                return (
                  <div
                    className={`p-4 rounded-2xl border text-xs flex gap-3 items-start ${
                      isLight
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    {isCompanyAccountLoading ? (
                      <RefreshCw className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5 animate-spin" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1.5 flex-1">
                      <p className="font-semibold">
                        {isCompanyAccountLoading
                          ? 'Loading payment account...'
                          : quotaLimitHit
                          ? 'Server busy — daily limit temporarily reached'
                          : 'Payment account not loaded yet'}
                      </p>
                      <p className={`text-[11px] leading-relaxed ${isLight ? 'text-amber-900/80' : 'text-stone-300'}`}>
                        {isCompanyAccountLoading
                          ? 'Please wait while we fetch the company payment details.'
                          : quotaLimitHit
                          ? 'Our server daily limit was temporarily reached and resets automatically at midnight Pacific time. Please tap Refresh Account shortly.'
                          : 'Tap Refresh Account to load the company payment details.'}
                      </p>
                      {!isCompanyAccountLoading && !isVerifyingLiveAccount && (
                        <button
                          type="button"
                          onClick={() => verifyLiveCompanyAccount()}
                          className="mt-1 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-semibold text-xs cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Refresh Account</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Simple Section Intro */}
              <div className="px-0.5 space-y-1">
                <h2 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  Select a Quick Code Plan
                </h2>
                <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>
                  Tap the plan you want. You will see the payment details on the next screen.
                </p>
              </div>

              {/* Clean Grouped Plan List */}
              <div
                className={`rounded-2xl border overflow-hidden divide-y ${
                  isLight
                    ? 'bg-white border-slate-200/90 divide-slate-100 shadow-xs'
                    : 'bg-[#13141a] border-stone-800 divide-stone-800/80'
                }`}
              >
                {plans.map((p) => {
                  const isUnlimited = p.withdrawals >= 999;
                  const shortTitle = isUnlimited
                    ? 'Unlimited Withdrawals'
                    : `${p.withdrawals} Withdrawal${p.withdrawals > 1 ? 's' : ''}`;
                  const simpleDesc = isUnlimited
                    ? 'Never expires · Best value'
                    : p.withdrawals === 1
                    ? 'Good for 1 bank withdrawal'
                    : `Good for ${p.withdrawals} bank withdrawals`;

                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPlan(p)}
                      className={`w-full px-4 py-4 text-left flex items-center justify-between gap-4 transition-colors cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
                        isLight
                          ? 'hover:bg-slate-50 active:bg-slate-100/80'
                          : 'hover:bg-white/[0.03] active:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <span
                          className={`text-[15px] font-semibold block leading-snug ${
                            isLight ? 'text-slate-900' : 'text-white'
                          }`}
                        >
                          {shortTitle}
                        </span>
                        <span
                          className={`text-xs block mt-0.5 ${
                            isUnlimited
                              ? isLight
                                ? 'text-amber-700 font-medium'
                                : 'text-amber-400 font-medium'
                              : isLight
                              ? 'text-slate-500'
                              : 'text-stone-400'
                          }`}
                        >
                          {simpleDesc}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 flex-shrink-0">
                        <span
                          className={`text-base font-bold font-mono tabular-nums ${
                            isLight ? 'text-slate-950' : 'text-white'
                          }`}
                        >
                          {formatNaira(p.amount)}
                        </span>
                        <ChevronRight
                          className={`w-4 h-4 ${isLight ? 'text-slate-400' : 'text-stone-500'}`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Simple 3-Step Guide */}
              <div
                className={`px-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] ${
                  isLight ? 'text-slate-500' : 'text-stone-400'
                }`}
              >
                <span>1. Tap a plan</span>
                <span aria-hidden="true">·</span>
                <span>2. Transfer &amp; upload receipt</span>
                <span aria-hidden="true">·</span>
                <span>3. Receive your Quick Code</span>
              </div>
            </div>
          )}

          {/* STEP 2: Payment Details & Mandatory Receipt Upload */}
          {step === 'payment' && selectedPlan && (
            !hasVerifiedLiveAccount || isVerifyingLiveAccount || !isCompanyAccountSet ? (
              <div className="space-y-4 animate-in fade-in">
                <div className="p-4 rounded-3xl bg-[#15161c] border border-amber-500/40 space-y-3">
                  <div className="flex items-center justify-between border-b border-stone-800 pb-2">
                    <span className="text-xs text-stone-400">Selected Plan</span>
                    <span className="text-xs font-bold text-amber-400">{selectedPlan.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-stone-400">Amount to Transfer</span>
                    <span className="text-lg font-extrabold text-white font-mono">
                      {formatNaira(selectedPlan.amount)}
                    </span>
                  </div>
                </div>

                <div className="p-6 rounded-3xl bg-[#15161c] border border-amber-500/30 text-center space-y-4 shadow-xl">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                    {isVerifyingLiveAccount || isCompanyAccountLoading ? (
                      <RefreshCw className="w-7 h-7 animate-spin" />
                    ) : (
                      <Clock className="w-7 h-7 animate-pulse" />
                    )}
                  </div>
                  <div className="space-y-1">
                    {(() => {
                      const isChecking = isVerifyingLiveAccount || isCompanyAccountLoading;
                      const quotaLimitHit = !isChecking && isFirestoreQuotaExhausted();
                      const unconfiguredOnServer = !isChecking && hasVerifiedLiveAccount && !isCompanyAccountSet;
                      return (
                        <>
                          <span className="text-[10px] uppercase font-black tracking-widest text-amber-400 px-3 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 inline-block">
                            {isChecking
                              ? 'VERIFYING LATEST ACCOUNT'
                              : quotaLimitHit
                              ? 'SERVER BUSY'
                              : unconfiguredOnServer
                              ? 'NO ACCOUNT SET'
                              : 'VERIFICATION NEEDED'}
                          </span>
                          <h3 className="text-base font-bold text-white">
                            {isChecking
                              ? 'Fetching Latest Company Account...'
                              : quotaLimitHit
                              ? 'Daily Server Limit Reached'
                              : unconfiguredOnServer
                              ? 'Company Account Temporarily Unavailable'
                              : 'Unable to Verify Latest Account'}
                          </h3>
                          <p className="text-xs text-stone-400 max-w-xs mx-auto leading-relaxed">
                            {isChecking
                              ? 'Please wait a moment while we confirm the latest official company payment account.'
                              : quotaLimitHit
                              ? 'Our daily database limit was temporarily reached and resets automatically at midnight Pacific time. Please tap Refresh Account shortly.'
                              : unconfiguredOnServer
                              ? 'The admin has not set an active payment account right now. Please check back shortly or tap Refresh Account.'
                              : 'For your safety, we must confirm the latest active payment account before showing bank details. Please check your internet and tap Refresh Account.'}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => verifyLiveCompanyAccount()}
                      disabled={isVerifyingLiveAccount || isCompanyAccountLoading}
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingLiveAccount || isCompanyAccountLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('select')}
                      className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Change Selected Plan
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitPayment} className="space-y-4 animate-in fade-in">
                <div className={`p-4 rounded-3xl border space-y-3 ${
                  isLight ? 'bg-white border-amber-300 shadow-sm' : 'bg-[#15161c] border-amber-500/40'
                }`}>
                  <div className={`flex items-center justify-between border-b pb-2 ${
                    isLight ? 'border-slate-200' : 'border-stone-800'
                  }`}>
                    <span className={`text-xs ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>Selected Plan</span>
                    <span className="text-xs font-bold text-amber-500">{selectedPlan.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>Amount to Transfer</span>
                    <span className={`text-lg font-extrabold font-mono ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {formatNaira(selectedPlan.amount)}
                    </span>
                  </div>
                </div>

                {/* Official Female Voice Guide & Payment Rules Notice */}
                <div
                  className={`p-4 rounded-3xl border transition-all ${
                    isVoicePlaying
                      ? isLight
                        ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-400/50 shadow-md'
                        : 'bg-gradient-to-br from-amber-500/15 via-[#1a1712] to-amber-500/5 border-amber-500/60 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/40'
                      : isLight
                      ? 'bg-white border-amber-300 shadow-sm'
                      : 'bg-[#15161c] border-amber-500/40 shadow-sm'
                  } space-y-3`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-9 h-9 rounded-2xl flex items-center justify-center transition-all ${
                          isVoicePlaying
                            ? 'bg-amber-400 text-black shadow-md shadow-amber-400/30 animate-pulse'
                            : 'bg-amber-500/15 text-amber-500 border border-amber-500/30'
                        }`}
                      >
                        <Volume2 className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className={`text-xs font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>Official Voice Guide</h4>
                          <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold border ${
                            isLight
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}>
                            FEMALE VOICE
                          </span>
                        </div>
                        <p className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>
                          {isVoicePlaying ? 'Playing explanation...' : 'Security and bank payment instructions'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (isVoicePlaying) {
                          voiceGuide.pause();
                        } else {
                          voiceGuide.play();
                        }
                      }}
                      className={`py-1.5 px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm ${
                        isVoicePlaying
                          ? 'bg-amber-400 hover:bg-amber-300 text-black'
                          : isLight
                          ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300'
                          : 'bg-stone-800 hover:bg-stone-700 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {isVoicePlaying ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Headphones className="w-3.5 h-3.5 text-amber-500" />
                          <span>Play Voice</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Animated Soundwave Visualizer when Playing */}
                  {isVoicePlaying && (
                    <div className={`flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-2xl border animate-in fade-in ${
                      isLight ? 'bg-amber-100/70 border-amber-300' : 'bg-black/60 border-amber-500/30'
                    }`}>
                      <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mr-2">Speaking:</span>
                      <div className="w-1 h-3.5 bg-amber-500 rounded-full animate-bounce [animation-delay:0ms]" />
                      <div className="w-1 h-5 bg-amber-500 rounded-full animate-bounce [animation-delay:150ms]" />
                      <div className="w-1 h-2.5 bg-amber-500 rounded-full animate-bounce [animation-delay:300ms]" />
                      <div className="w-1 h-4 bg-amber-500 rounded-full animate-bounce [animation-delay:75ms]" />
                      <div className="w-1 h-2 bg-amber-500 rounded-full animate-bounce [animation-delay:220ms]" />
                      <span className={`text-[10px] ml-2 italic ${isLight ? 'text-slate-700' : 'text-stone-300'}`}>
                        "Nex-PlayNG is 100% legit... Do NOT use OPay or PalmPay..."
                      </span>
                    </div>
                  )}

                  {/* Core Payment Rules from Voice Guide */}
                  <div className={`space-y-1.5 pt-1 text-[11px] border-t ${
                    isLight ? 'border-slate-200' : 'border-stone-800/80'
                  }`}>
                    <div className={`flex items-start gap-2 ${isLight ? 'text-slate-700' : 'text-stone-200'}`}>
                      <span className="text-emerald-500 font-bold shrink-0">✓</span>
                      <span>
                        <strong className="text-emerald-600 dark:text-emerald-400 font-bold">Nex-PlayNG is 100% Legit:</strong> Verified platform with instant payout approvals.
                      </span>
                    </div>
                    <div className={`flex items-start gap-2 ${isLight ? 'text-red-700' : 'text-red-300'}`}>
                      <span className="text-red-500 font-bold shrink-0">✕</span>
                      <span>
                        <strong className="text-red-600 dark:text-red-400 font-bold">Do NOT use OPay or PalmPay:</strong> Transfers from OPay or PalmPay are not accepted for Quick Code purchase.
                      </span>
                    </div>
                    <div className={`flex items-start gap-2 ${isLight ? 'text-amber-900' : 'text-amber-300/95'}`}>
                      <span className="text-amber-500 font-bold shrink-0">★</span>
                      <span>
                        <strong className="text-amber-600 dark:text-amber-400 font-bold">Use Moniepoint, POS, or other banks:</strong> Pay using Moniepoint, a POS machine, or commercial banks (Zenith, GTBank, Access, UBA, etc.) for instant confirmation.
                      </span>
                    </div>
                  </div>
                </div>

              {/* Company Account Details Card */}
              <div className={`p-5 rounded-3xl border space-y-3 shadow-lg ${
                isLight ? 'bg-white border-amber-300' : 'bg-[#15161c] border-amber-500/40'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-500 uppercase tracking-wider block">
                    Official Company Account
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => verifyLiveCompanyAccount()}
                      disabled={isVerifyingLiveAccount || isCompanyAccountLoading}
                      title="Verify latest account"
                      className={`p-1 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                        isLight
                          ? 'bg-slate-50 border-slate-200 text-slate-500 hover:text-amber-600'
                          : 'bg-[#1c1e26] border-stone-800 text-stone-400 hover:text-amber-400'
                      }`}
                    >
                      <RefreshCw className={`w-3 h-3 ${isVerifyingLiveAccount || isCompanyAccountLoading ? 'animate-spin' : ''}`} />
                    </button>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                      isLight
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    }`}>
                      Verified Account
                    </span>
                  </div>
                </div>

                {/* Account Number */}
                <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1c1e26] border-stone-800'
                }`}>
                  <div>
                    <span className={`text-[10px] uppercase block font-semibold ${
                      isLight ? 'text-slate-500' : 'text-stone-500'
                    }`}>
                      Account Number
                    </span>
                    <span className={`text-lg font-bold tracking-wider font-mono ${
                      isLight ? 'text-slate-900' : 'text-white'
                    }`}>
                      {companyAccount.accountNumber}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(companyAccount.accountNumber, 'acc')}
                    className="py-1.5 px-3 rounded-xl bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5 hover:bg-amber-300 transition-colors cursor-pointer shadow-sm"
                  >
                    {copied === 'acc' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied === 'acc' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {/* Bank Name */}
                <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1c1e26] border-stone-800'
                }`}>
                  <div>
                    <span className={`text-[10px] uppercase block font-semibold ${
                      isLight ? 'text-slate-500' : 'text-stone-500'
                    }`}>
                      Bank Name
                    </span>
                    <span className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{companyAccount.bankName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(companyAccount.bankName, 'bank')}
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      isLight ? 'text-slate-400 hover:text-amber-600' : 'text-stone-400 hover:text-amber-400'
                    }`}
                  >
                    {copied === 'bank' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Account Name */}
                <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1c1e26] border-stone-800'
                }`}>
                  <div>
                    <span className={`text-[10px] uppercase block font-semibold ${
                      isLight ? 'text-slate-500' : 'text-stone-500'
                    }`}>
                      Account Name
                    </span>
                    <span className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{companyAccount.accountName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(companyAccount.accountName, 'name')}
                    className={`p-1.5 rounded-lg cursor-pointer ${
                      isLight ? 'text-slate-400 hover:text-amber-600' : 'text-stone-400 hover:text-amber-400'
                    }`}
                  >
                    {copied === 'name' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Upload Receipt Section with Mandatory Guard */}
              <div className={`p-5 rounded-3xl border space-y-3 shadow-lg ${
                isLight ? 'bg-white border-slate-200' : 'bg-[#15161c] border-stone-800'
              }`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold block ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    Upload Payment Receipt <span className="text-amber-500">*</span>
                  </span>
                  <span className={`text-[10px] font-medium ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>Required for Company Approval</span>
                </div>

                {selectedFile || receiptUrl ? (
                  /* Attached File Preview */
                  <div className="p-3.5 rounded-2xl bg-[#1c1e26] border-2 border-emerald-500/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-white truncate max-w-[180px] block">
                            {selectedFile ? selectedFile.name : 'Receipt Screenshot'}
                          </span>
                          <span className="text-[10px] text-emerald-400 font-semibold">
                            Receipt Attached • Ready to Submit
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleRemoveFile}
                        className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title="Remove and select another file"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Change</span>
                      </button>
                    </div>

                    {/* Image Preview */}
                    {receiptUrl && (
                      <div className="w-full max-h-36 rounded-xl overflow-hidden border border-stone-800 bg-black/50 flex items-center justify-center">
                        <img
                          src={receiptUrl}
                          alt="Receipt Preview"
                          className="max-h-36 w-auto object-contain"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  /* Drag & Drop File Selector */
                  <label className={`border-2 border-dashed rounded-2xl p-6 text-center space-y-2 cursor-pointer transition-colors block group ${
                    isLight
                      ? 'border-amber-400/80 hover:border-amber-500 bg-amber-50/30 hover:bg-amber-50/60'
                      : 'border-amber-500/40 hover:border-amber-400 bg-[#1c1e26]/50'
                  }`}>
                    <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/10 group-hover:bg-amber-500/20 flex items-center justify-center text-amber-500 transition-colors">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div>
                      <p className={`text-xs font-bold transition-colors ${
                        isLight ? 'text-slate-800 group-hover:text-amber-600' : 'text-stone-200 group-hover:text-amber-400'
                      }`}>
                        Click to select payment screenshot
                      </p>
                      <p className={`text-[10px] mt-0.5 ${isLight ? 'text-slate-500' : 'text-stone-500'}`}>
                        PNG, JPG or PDF transfer receipt from your banking app
                      </p>
                    </div>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </label>
                )}

                {/* Submit Button Guarded by File Selection */}
                <button
                  type="submit"
                  disabled={(!selectedFile && !receiptUrl) || isUploading}
                  className={`w-full py-4 rounded-2xl font-black text-xs sm:text-sm tracking-wide flex items-center justify-center gap-2 transition-all shadow-lg ${
                    !selectedFile && !receiptUrl
                      ? 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed shadow-none'
                      : isUploading
                      ? 'bg-amber-500/60 text-black cursor-not-allowed animate-pulse'
                      : 'bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-black shadow-amber-500/20 cursor-pointer active:scale-98'
                  }`}
                >
                  {isUploading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-black" />
                      <span>Submitting to Company Dashboard...</span>
                    </>
                  ) : !selectedFile && !receiptUrl ? (
                    <>
                      <Upload className="w-4 h-4 text-stone-500" />
                      <span>Attach Payment Screenshot First</span>
                    </>
                  ) : (
                    <>
                      <span>Submit Payment for Company Approval</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )
        )}

          {/* STEP 3: Submission Success Confirmation (Auto-Verified or Awaiting Company Review) */}
          {step === 'success' && (
            completedReq?.status === 'approved' && completedReq.generatedCode ? (
              <div className={`p-6 rounded-3xl border-2 border-emerald-500/50 text-center space-y-4 animate-in fade-in shadow-2xl ${
                isLight ? 'bg-white text-slate-900' : 'bg-[#15161c] text-white'
              }`}>
                <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-tr from-emerald-500 to-green-300 p-1 shadow-xl shadow-emerald-500/30 flex items-center justify-center animate-bounce">
                  <div className={`w-full h-full rounded-full flex items-center justify-center text-emerald-500 ${
                    isLight ? 'bg-white' : 'bg-[#15161c]'
                  }`}>
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] uppercase font-black tracking-widest text-emerald-600 dark:text-emerald-400 px-3 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 inline-block">
                    PAYMENT VERIFIED &amp; APPROVED
                  </span>
                  <h2 className={`text-xl font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    Your Quick Code is Ready!
                  </h2>
                  <p className={`text-xs leading-relaxed max-w-xs mx-auto ${isLight ? 'text-slate-600' : 'text-stone-300'}`}>
                    Your payment receipt has been verified and your withdrawal authorization code is activated immediately.
                  </p>
                </div>

                {/* Display Generated Quick Code Card */}
                <div className={`p-4 rounded-2xl border-2 text-center space-y-3 shadow-lg ${
                  isLight
                    ? 'bg-amber-50/80 border-amber-400 text-slate-900'
                    : 'bg-gradient-to-br from-[#1c1a14] via-[#231e13] to-[#17140f] border-amber-500/50'
                }`}>
                  <span className="text-[10px] text-amber-500 font-extrabold uppercase tracking-widest block">
                    Withdrawal Authorization Code
                  </span>
                  <div className="flex items-center justify-center gap-2">
                    <span className="font-mono text-2xl sm:text-3xl font-black text-amber-500 tracking-wider">
                      {formatQuickCodeDisplay(completedReq.generatedCode)}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(formatQuickCodeDisplay(completedReq.generatedCode), 'succ_qc')}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors shadow-md active:scale-95"
                      title="Copy Quick Code"
                    >
                      {copied === 'succ_qc' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-black" />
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
                  <div className={`text-[11px] border-t pt-2 flex items-center justify-between ${
                    isLight ? 'border-amber-200 text-slate-700' : 'border-stone-800/80 text-stone-300'
                  }`}>
                    <span className={isLight ? 'text-slate-500' : 'text-stone-400'}>Plan:</span>
                    <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                      {completedReq.planName} ({completedReq.withdrawalsCount && completedReq.withdrawalsCount >= 999 ? 'Unlimited withdrawals authorized' : `${completedReq.withdrawalsCount || 1} withdrawal authorized`})
                    </span>
                  </div>
                </div>

                {/* Minimum withdrawal notice revealed upon purchasing a code */}
                <div className={`p-3 rounded-2xl border text-left text-xs space-y-1 ${
                  isLight ? 'bg-amber-50 border-amber-200' : 'bg-amber-500/10 border-amber-500/30'
                }`}>
                  <div className="flex items-center gap-1.5 text-amber-500 font-bold">
                    <Info className="w-4 h-4 flex-shrink-0" />
                    <span>Minimum Withdrawal Requirement</span>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${isLight ? 'text-slate-600' : 'text-stone-300'}`}>
                    With your active Quick Code, the minimum withdrawal amount on Nex-PlayNG is <strong className="text-amber-500 font-mono">₦100,000</strong>.
                  </p>
                </div>

                <div className="pt-2 space-y-2">
                  {onGoToWithdraw && (
                    <button
                      type="button"
                      onClick={onGoToWithdraw}
                      className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-black font-extrabold text-xs shadow-lg shadow-amber-400/20 flex items-center justify-center gap-2 cursor-pointer active:scale-98 transition-all"
                    >
                      <span>Proceed to Withdraw</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onBack}
                    className={`w-full py-3 rounded-xl font-bold text-xs transition-colors cursor-pointer border ${
                      isLight
                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200'
                        : 'bg-[#1c1e26] hover:bg-stone-800 text-stone-300 hover:text-white border-stone-800'
                    }`}
                  >
                    Return to Dashboard
                  </button>
                </div>
              </div>
            ) : (
              <div className={`p-6 rounded-3xl border-2 border-amber-500/50 text-center space-y-4 animate-in fade-in shadow-xl ${
                isLight ? 'bg-white text-slate-900' : 'bg-[#15161c] text-white'
              }`}>
                <div className="w-16 h-16 mx-auto rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 p-1 shadow-xl shadow-amber-500/30 flex items-center justify-center animate-bounce">
                  <div className={`w-full h-full rounded-full flex items-center justify-center text-amber-500 ${
                    isLight ? 'bg-white' : 'bg-[#15161c]'
                  }`}>
                    <CheckCircle2 className="w-9 h-9" />
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] uppercase font-black tracking-widest text-amber-500 px-3 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 inline-block">
                    SUBMISSION SUCCESSFUL
                  </span>
                  <h2 className={`text-xl font-black ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    Submitted for Company Approval
                  </h2>
                  <p className={`text-xs leading-relaxed max-w-xs mx-auto ${isLight ? 'text-slate-600' : 'text-stone-300'}`}>
                    Your payment receipt has been submitted directly to the Company Dashboard for verification.
                  </p>
                </div>

                <div className={`p-4 rounded-2xl border text-xs text-left space-y-1.5 ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1c1e26] border-amber-500/30'
                }`}>
                  <div className="flex items-center justify-between">
                    <span className={isLight ? 'text-slate-500' : 'text-stone-400'}>Status</span>
                    <span className="font-bold text-amber-500 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Awaiting Company Approval
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={isLight ? 'text-slate-500' : 'text-stone-400'}>Plan</span>
                    <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{selectedPlan?.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={isLight ? 'text-slate-500' : 'text-stone-400'}>Amount</span>
                    <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{formatNaira(selectedPlan?.amount || 0)}</span>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    onClick={onBack}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-black font-extrabold text-xs shadow-lg shadow-amber-400/20 cursor-pointer"
                  >
                    Return to Dashboard
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};
