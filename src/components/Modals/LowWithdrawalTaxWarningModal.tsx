import React, { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { AlertTriangle, ShieldAlert, ArrowRight, X } from 'lucide-react';
import { soundFx } from '../../utils/sound.ts';

interface LowWithdrawalTaxWarningModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGoToWithdraw: () => void;
  withdrawalAmount: number;
}

export const LowWithdrawalTaxWarningModal: React.FC<LowWithdrawalTaxWarningModalProps> = ({
  isOpen,
  onClose,
  onGoToWithdraw,
  withdrawalAmount,
}) => {
  const { isLight } = useTheme();
  const { formatNaira } = useAuth();

  useEffect(() => {
    if (isOpen) {
      soundFx.playError();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className={`relative w-full max-w-md rounded-3xl border-2 p-5 sm:p-6 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 ${
          isLight
            ? 'bg-white border-red-400 text-slate-900 shadow-red-500/20'
            : 'bg-gradient-to-b from-[#1f1418] via-[#15121a] to-[#0f0e14] border-red-500/60 text-white shadow-2xl'
        }`}
      >
        {/* Subtle warning glow */}
        <div
          className={`absolute -top-12 -right-12 w-44 h-44 rounded-full blur-3xl pointer-events-none ${
            isLight ? 'bg-red-300/30' : 'bg-red-500/20'
          }`}
        />

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className={`absolute top-4 right-4 p-2 rounded-full border transition-colors cursor-pointer z-20 ${
            isLight
              ? 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-200'
              : 'bg-stone-800/80 hover:bg-stone-700 text-stone-400 hover:text-white border-stone-700'
          }`}
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative z-10 space-y-4">
          {/* Header */}
          <div className="text-center space-y-2.5">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-br from-red-500 to-amber-500 text-white flex items-center justify-center shadow-lg shadow-red-500/30">
              <AlertTriangle className="w-9 h-9 stroke-[2.5]" />
            </div>

            <div className="space-y-1">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                  isLight
                    ? 'bg-red-100 text-red-800 border-red-300'
                    : 'bg-red-500/20 text-red-300 border-red-500/40'
                }`}
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Important Cashout Warning
              </span>
              <h2 className={`text-xl font-black leading-snug ${isLight ? 'text-slate-900' : 'text-white'}`}>
                Withdrawal Must Be More Than ₦400,000
              </h2>
            </div>
          </div>

          {/* Amount Comparison Box */}
          <div
            className={`p-3.5 rounded-2xl border space-y-2 text-xs ${
              isLight ? 'bg-red-50/70 border-red-200' : 'bg-red-950/30 border-red-500/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={isLight ? 'text-slate-600' : 'text-stone-300'}>Your Current Withdrawal:</span>
              <span className="font-mono font-black text-red-500 text-sm">
                {formatNaira(withdrawalAmount)}
              </span>
            </div>
            <div
              className={`flex items-center justify-between pt-2 border-t ${
                isLight ? 'border-red-200/80' : 'border-red-500/20'
              }`}
            >
              <span className={isLight ? 'text-slate-600' : 'text-stone-300'}>Minimum Required for Cashout:</span>
              <span className="font-mono font-black text-amber-500 text-sm">
                More than ₦400,000
              </span>
            </div>
          </div>

          {/* Warning Message */}
          <p className={`text-xs leading-relaxed text-center ${isLight ? 'text-slate-700' : 'text-stone-200'}`}>
            Please make sure the withdrawal you made is <strong>more than ₦400,000</strong>. If your withdrawal is not more than <strong>₦400,000</strong>, you might not receive your cashout. Please go to the Withdrawal page and withdraw <strong>more than ₦400,000</strong>.
          </p>

          {/* Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={onGoToWithdraw}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-black font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/25 transition-all cursor-pointer active:scale-[0.99]"
            >
              <span>Go &amp; Withdraw More Than ₦400,000</span>
              <ArrowRight className="w-4 h-4 stroke-[2.5]" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className={`w-full py-3 rounded-2xl text-xs font-bold transition-colors cursor-pointer ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                  : 'bg-stone-800/80 hover:bg-stone-700 text-stone-300 hover:text-white'
              }`}
            >
              Dismiss Notice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
