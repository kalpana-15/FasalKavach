import React from "react";
import { WifiOff, LogOut } from "lucide-react";
import { FasalKavachLogo } from "./ui/PastoralChrome";

export default function TopRoleBar({
  role,
  isOnline,
  showLogout = false,
  onLogout,
}) {
  const isAdmin = role === "admin";
  const isVerify = role === "verify";

  return (
    <header
      className={`sticky top-0 z-30 pt-safe border-b transition-colors ${
        isAdmin
          ? "bg-[#0B0D10]/95 backdrop-blur-md border-[#1E242B] text-[#F4F4F5]"
          : "bg-white/95 backdrop-blur-md border-[#E5E7EB] text-[#0F2E1A]"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        {/* Brand Logo (Dark variation on Admin #0B0D10, Light on Verify/PWA) */}
        <div className="flex items-center gap-4 min-h-[44px]">
          <FasalKavachLogo size="sm" variant={isAdmin ? "dark" : "light"} />
          {isAdmin && (
            <p className="text-xs text-[#9CA3AF] hidden md:block border-l border-[#1E242B] pl-3 font-medium">
              Agri-Ops Console
            </p>
          )}
          {isVerify && (
            <p className="text-xs font-semibold text-[#0F5E2E] font-devanagari hidden sm:block">
              सुबह फसल जांच · Morning Check
            </p>
          )}
        </div>

        {/* Right Status Controls */}
        <div className="flex items-center gap-2">
          {!isOnline && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${
                isAdmin
                  ? "bg-[#FBBF24]/10 border border-[#FBBF24]/30 text-[#FBBF24]"
                  : "bg-[#FFF7EB] border border-[#FEC84B] text-[#92400E]"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}

          {isAdmin && (
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#10B981]/10 border border-[#10B981]/20 text-xs font-semibold text-[#34D399]">
              <span className="relative flex h-2 w-2">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#34D399] opacity-60" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isOnline ? "bg-[#34D399]" : "bg-[#FBBF24]"
                  }`}
                />
              </span>
              {isOnline ? "Live Ops" : "Offline Ops"}
            </span>
          )}

          {showLogout && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              aria-label="Exit"
              title="Exit"
              className={`inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:h-[38px] sm:px-3 rounded-lg text-xs font-semibold transition shrink-0 ${
                isAdmin
                  ? "bg-[#171B22] hover:bg-[#F87171]/15 hover:text-[#FCA5A5] hover:border-[#F87171]/30 text-[#D4D4D8] border border-[#262E37]"
                  : "bg-[#FEF2F2] hover:bg-red-100 text-[#E8503E]"
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
