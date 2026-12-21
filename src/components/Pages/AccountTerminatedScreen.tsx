import React from 'react';
import { ShieldAlert, UserPlus, ArrowRight, AlertTriangle, LogIn } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.tsx';

interface AccountTerminatedScreenProps {
  email?: string;
  reason?: string;
  onCreateNewAccount: () => void;
  onSignInDifferent?: () => void;
}

export const AccountTerminatedScreen: React.FC<AccountTerminatedScreenProps> = ({
  email,
  reason,
  onCreateNewAccount,
  onSignInDifferent,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <div
      className={`min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 ${
        isDark
          ? 'bg-[#070B12] text-white'
          : 'bg-gradient-to-b from-rose-50/70 via-gray-50 to-white text-gray-900'
      }`}
    >
      <div
        className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-[#0F1623] border-red-900/50 shadow-black/60'
            : 'bg-white border-red-100 shadow-red-100/60'
        }`}
      >
        {/* Top Red Banner */}
        <div
          className={`px-6 pt-8 pb-6 text-center border-b ${
            isDark
              ? 'bg-gradient-to-b from-red-950/70 to-[#0F1623] border-red-900/40'
              : 'bg-gradient-to-b from-red-50 to-white border-red-100'
          }`}
        >
          <div className="mx-auto w-20 h-20 rounded-full bg-red-600/15 border-2 border-red-500/40 flex items-center justify-center mb-4">
            <div className="w-14 h-14 rounded-full bg-red-600 flex items-center justify-center shadow-lg shadow-red-600/30">
              <ShieldAlert className="w-8 h-8 text-white" />
            </div>
          </div>

          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-red-500 mb-1.5">
            Access Revoked
          </p>
          <h1
            className={`text-2xl sm:text-[26px] font-black tracking-tight ${
              isDark ? 'text-white' : 'text-gray-900'
            }`}
          >
            Account Terminated
          </h1>
          <p
            className={`mt-2 text-sm leading-relaxed ${
              isDark ? 'text-gray-300' : 'text-gray-600'
            }`}
          >
            {reason && !reason.toLowerCase().includes('admin dashboard')
              ? reason
              : 'This account has been terminated and can no longer be accessed on this device.'}
          </p>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {email && (
            <div
              className={`rounded-2xl p-3.5 border flex items-center justify-between gap-3 ${
                isDark
                  ? 'bg-gray-900/70 border-gray-800'
                  : 'bg-gray-50 border-gray-200/80'
              }`}
            >
              <div className="min-w-0">
                <p
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    isDark ? 'text-gray-400' : 'text-gray-500'
                  }`}
                >
                  Terminated Account
                </p>
                <p
                  className={`text-sm font-bold truncate mt-0.5 ${
                    isDark ? 'text-gray-100' : 'text-gray-900'
                  }`}
                >
                  {email}
                </p>
              </div>
              <span className="shrink-0 text-xs font-extrabold uppercase tracking-wide text-red-500">
                Removed
              </span>
            </div>
          )}

          <div
            className={`rounded-2xl p-4 border flex items-start gap-3 ${
              isDark
                ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-500 mt-0.5" />
            <div className="text-xs sm:text-[13px] leading-relaxed">
              <p className="font-bold mb-1">Create a New Account to Continue</p>
              <p className={isDark ? 'text-amber-200/80' : 'text-amber-800'}>
                Your previous account can no longer be accessed. Please register a new Nex-PlayNG account to continue using the platform.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCreateNewAccount}
            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-sm sm:text-base shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2.5 transition-all cursor-pointer"
          >
            <UserPlus className="w-5 h-5" />
            <span>Create New Account</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {onSignInDifferent && (
            <button
              type="button"
              onClick={onSignInDifferent}
              className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                isDark
                  ? 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/60'
                  : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in to a different existing account</span>
            </button>
          )}
        </div>
      </div>

      <p className={`mt-6 text-xs ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
        Nex-PlayNG Account Security
      </p>
    </div>
  );
};
