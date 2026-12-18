import React from "react";
import { Shield, Download, WifiOff, Server, LogOut } from "lucide-react";

export default function TopRoleBar({
  role,
  isOnline,
  canInstall,
  isInstalled,
  onPromptInstall,
  showLogout = false,
  onLogout,
}) {
  const isAdmin = role === "admin";
  const isVerify = role === "verify";

  return (
    <header
      className={`sticky top-0 z-30 pt-safe border-b transition-colors ${
        isAdmin
          ? "bg-slate-950/95 backdrop-blur border-slate-800 text-slate-100"
          : "bg-white/95 backdrop-blur-md border-[#E5EBE7] text-[#1E293B]"
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        {/* Brand Logo */}
        <div className="flex items-center gap-2.5 min-h-[48px]">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-sm ${
              isAdmin
                ? "bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
                : "bg-[#14532D] text-white"
            }`}
          >
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-lg sm:text-xl font-extrabold tracking-tight ${
                  isAdmin ? "text-white" : "text-[#1E293B]"
                }`}
              >
                FasalKavach
              </span>
              <span
                className={`text-base font-bold font-devanagari ${
                  isAdmin ? "text-emerald-400" : "text-[#166534]"
                }`}
              >
                फसलकवच
              </span>
            </div>
            {isAdmin && (
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Agri-Ops Microclimate Frost &amp; Late Blight Console
              </p>
            )}
            {isVerify && (
              <p className="text-xs font-semibold text-[#166534] font-devanagari">
                सुबह फसल जांच · Morning Check
              </p>
            )}
          </div>
        </div>

        {/* Right Status Controls (Strict Single-Role — No Cross-Role Switcher) */}
        <div className="flex items-center gap-2">
          {!isOnline && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${
                isAdmin
                  ? "bg-amber-950/80 border border-amber-700 text-amber-200"
                  : "bg-[#FFFBEB] text-[#D97706]"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}

          {isAdmin && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-sky-300">
              <Server className="w-3.5 h-3.5" />
              Admin Console
            </span>
          )}

          {canInstall && !isInstalled && !isVerify && (
            <button
              type="button"
              onClick={onPromptInstall}
              className={`inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl text-xs font-bold transition ${
                isAdmin
                  ? "bg-slate-900 hover:bg-slate-800 border border-emerald-500/50 text-emerald-300"
                  : "bg-[#F0F5F2] hover:bg-[#E2EDE6] text-[#14532D]"
              }`}
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          )}

          {showLogout && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-[#FEF2F2] hover:bg-red-100 text-[#DC2626] text-xs sm:text-sm font-bold transition"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Log out</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
