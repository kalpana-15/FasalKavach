import React from "react";
import { Download, WifiOff, Server, LogOut } from "lucide-react";
import { FasalKavachLogo } from "./ui/PastoralChrome";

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
          ? "bg-[#0F5E2E] border-[#2E8B57]/40 text-white"
          : "bg-white/95 backdrop-blur-md border-[#E5E7EB] text-[#0F2E1A]"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        {/* Brand Logo (Dark variation on Admin #0F5E2E, Light on Verify/PWA) */}
        <div className="flex items-center gap-4 min-h-[48px]">
          <FasalKavachLogo size="sm" variant={isAdmin ? "dark" : "light"} />
          {isAdmin && (
            <p className="text-xs text-[#DFF2DB] hidden md:block border-l border-white/20 pl-3 font-medium">
              Samay Par Suchna, Surakshit Fasal · Agri-Ops Console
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
                  ? "bg-[#FEC84B]/20 border border-[#FEC84B] text-[#FEC84B]"
                  : "bg-[#FFF7EB] border border-[#FEC84B] text-[#92400E]"
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" />
              Offline
            </span>
          )}

          {isAdmin && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-[#DFF2DB]">
              <Server className="w-3.5 h-3.5" />
              Admin Operations
            </span>
          )}

          {canInstall && !isInstalled && !isVerify && (
            <button
              type="button"
              onClick={onPromptInstall}
              className={`inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl text-xs font-bold transition ${
                isAdmin
                  ? "bg-[#2E8B57] hover:bg-white hover:text-[#0F5E2E] text-white"
                  : "bg-[#DFF2DB] hover:bg-[#2E8B57]/20 text-[#0F5E2E]"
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
              aria-label="Exit"
              title="Exit"
              className={`inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:h-10 sm:px-3.5 rounded-xl text-xs sm:text-sm font-bold transition shrink-0 ${
                isAdmin
                  ? "bg-white/10 hover:bg-[#E8503E] text-white border border-white/20"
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
