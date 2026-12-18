import React from "react";
import { ArrowLeft, WifiOff, Download } from "lucide-react";

export function ShieldEmblem({ className = "w-11 h-11", variant = "light" }) {
  const isDark = variant === "dark";
  return (
    <svg viewBox="0 0 120 128" fill="none" className={className} aria-hidden="true">
      <path
        d="M60 10L18 28V61C18 90 36 111 60 120C84 111 102 90 102 61V28L60 10Z"
        fill={isDark ? "#0F5E2E" : "#FFFFFF"}
        stroke={isDark ? "#FFFFFF" : "#0F5E2E"}
        strokeWidth="7"
        strokeLinejoin="round"
      />
      {/* Sunlit hill */}
      <path
        d="M24 77C37 62 60 58 96 65C95 77 89 89 80 98C63 90 42 87 24 77Z"
        fill={isDark ? "#2E8B57" : "#FEC84B"}
      />
      {/* Crop furrows */}
      <path
        d="M25 81C44 68 69 68 95 81C89 96 76 108 60 114C44 108 31 96 25 81Z"
        fill={isDark ? "#FFFFFF" : "#2E8B57"}
        fillOpacity={isDark ? "0.22" : "1"}
      />
      <path
        d="M33 93C47 81 65 78 88 89"
        stroke={isDark ? "#FFFFFF" : "#FFFFFF"}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path
        d="M42 103C54 93 68 91 83 98"
        stroke={isDark ? "#DFF2DB" : "#DFF2DB"}
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Sprout */}
      <path
        d="M60 66V41"
        stroke={isDark ? "#FFFFFF" : "#0F5E2E"}
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M60 51C60 41 70 33 80 34C79 44 71 52 60 51Z"
        fill={isDark ? "#DFF2DB" : "#2E8B57"}
      />
      <path
        d="M60 55C60 45 50 37 40 38C41 48 49 56 60 55Z"
        fill={isDark ? "#FFFFFF" : "#0F5E2E"}
      />
    </svg>
  );
}

export function FasalKavachLogo({
  size = "md",
  variant = "light",
  showIcon = true,
  showTagline = false,
  tagline = "Aapki Fasal, Hamara Suraksha Saathi",
}) {
  const isLg = size === "lg";
  const isDark = variant === "dark";

  return (
    <div className="inline-flex flex-col items-center select-none">
      <div className={`inline-flex items-center ${isLg ? "gap-2.5 sm:gap-3" : "gap-2"}`}>
        {showIcon && (
          <ShieldEmblem
            variant={variant}
            className={isLg ? "w-11 h-11 sm:w-14 sm:h-14 shrink-0" : "w-8 h-8 sm:w-9 sm:h-9 shrink-0"}
          />
        )}
        <div className="flex flex-col items-center">
          <span
            className={`font-display font-extrabold tracking-tight leading-none ${
              isDark ? "text-white" : "text-[#0F5E2E]"
            } ${isLg ? "text-2xl sm:text-4xl" : "text-lg sm:text-2xl"}`}
          >
            FasalKavach
          </span>
          <div className="flex items-center gap-1.5 sm:gap-2 mt-1 w-full justify-center">
            <span
              className={`h-[1.5px] ${isLg ? "w-5 sm:w-7" : "w-4 sm:w-5"} ${
                isDark ? "bg-white/40" : "bg-[#2E8B57]/45"
              }`}
            />
            <span
              className={`font-bold font-devanagari leading-none ${
                isDark ? "text-[#DFF2DB]" : "text-[#0F5E2E]"
              } ${isLg ? "text-sm sm:text-lg" : "text-xs sm:text-sm"}`}
            >
              फसलकवच
            </span>
            <span
              className={`h-[1.5px] ${isLg ? "w-5 sm:w-7" : "w-4 sm:w-5"} ${
                isDark ? "bg-white/40" : "bg-[#2E8B57]/45"
              }`}
            />
          </div>
        </div>
      </div>

      {showTagline && (
        <p
          className={`mt-1.5 sm:mt-2 font-display font-semibold tracking-wide ${
            isDark ? "text-[#DFF2DB]" : "text-[#2E8B57]"
          } ${isLg ? "text-xs sm:text-base" : "text-[11px] sm:text-xs"}`}
        >
          {tagline}
        </p>
      )}
    </div>
  );
}

export function FarmerHeroIllustration() {
  return (
    <div className="relative w-24 h-24 sm:w-32 sm:h-32 mx-auto flex items-center justify-center">
      <svg viewBox="0 0 140 140" className="w-full h-full" aria-hidden="true">
        <circle cx="70" cy="70" r="64" fill="#DFF2DB" />
        <circle cx="102" cy="36" r="14" fill="#FEC84B" opacity="0.45" />
        <path
          d="M14 96 Q45 78 74 92 T128 86 L128 122 Q98 134 70 134 Q42 134 14 122 Z"
          fill="#2E8B57"
          opacity="0.22"
        />
        <ellipse cx="32" cy="84" rx="8" ry="16" transform="rotate(-22 32 84)" fill="#2E8B57" opacity="0.55" />
        <ellipse cx="108" cy="84" rx="8" ry="16" transform="rotate(22 108 84)" fill="#2E8B57" opacity="0.55" />
        {/* Farmer figure */}
        <path d="M40 120 C42 94 52 84 70 84 C88 84 98 94 100 120 Z" fill="#FFF7EB" />
        <path d="M48 92 L58 120 L48 120 Z" fill="#0F5E2E" />
        <circle cx="70" cy="60" r="18" fill="#FDBA74" />
        {/* Turban */}
        <path d="M50 56 C50 40 90 40 90 56 C84 50 56 50 50 56 Z" fill="#FFF7EB" />
        <path d="M52 49 C58 38 82 38 88 49" stroke="#FEC84B" strokeWidth="2.8" fill="none" />
        {/* Eyes & smile */}
        <circle cx="64" cy="61" r="1.8" fill="#0F2E1A" />
        <circle cx="76" cy="61" r="1.8" fill="#0F2E1A" />
        <path d="M65 68 Q70 72 75 68" stroke="#0F2E1A" strokeWidth="2" strokeLinecap="round" fill="none" />
        {/* Smartphone in hand */}
        <rect x="82" y="76" width="16" height="26" rx="3.5" fill="#0F2E1A" />
        <rect x="84.5" y="79" width="11" height="17" rx="1.5" fill="#DFF2DB" />
        <path d="M98 70 L103 65 M102 76 L108 75" stroke="#2E8B57" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function LeafTriageEmptyIllustration() {
  return (
    <div className="w-24 h-24 mx-auto flex items-center justify-center">
      <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
        <circle cx="60" cy="60" r="54" fill="#FFF7EB" />
        <path
          d="M22 86 Q48 70 72 82 T106 78 L106 102 Q84 114 60 114 Q36 114 22 102 Z"
          fill="#DFF2DB"
        />
        {/* Leaf */}
        <path
          d="M60 28C38 38 30 62 36 82C42 92 52 96 60 96C68 96 78 92 84 82C90 62 82 38 60 28Z"
          fill="#2E8B57"
        />
        <path
          d="M60 36V94M60 58L74 47M60 72L46 61"
          stroke="#DFF2DB"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        {/* Morning sun/dew spark */}
        <circle cx="88" cy="36" r="8" fill="#FEC84B" />
      </svg>
    </div>
  );
}

export function PastoralBottomHills() {
  return (
    <div className="pointer-events-none w-full overflow-x-clip leading-none select-none mt-auto">
      <svg
        viewBox="0 0 1440 160"
        preserveAspectRatio="none"
        className="w-full h-16 sm:h-28"
        aria-hidden="true"
      >
        <path
          d="M0,96 C260,34 480,140 760,88 C1020,40 1240,115 1440,68 L1440,160 L0,160 Z"
          fill="#DFF2DB"
          fillOpacity="0.9"
        />
        <path
          d="M0,124 C320,84 580,152 920,108 C1140,80 1310,126 1440,104 L1440,160 L0,160 Z"
          fill="#2E8B57"
          fillOpacity="0.22"
        />
        <path
          d="M0,142 C420,118 760,158 1120,130 C1280,118 1380,136 1440,132 L1440,160 L0,160 Z"
          fill="#0F5E2E"
          fillOpacity="0.18"
        />
      </svg>
    </div>
  );
}

export function PastoralTopBar({
  onBack,
  onGoHome,
  isOnline = true,
  canInstall = false,
  isInstalled = false,
  onPromptInstall,
  rightSlot = null,
}) {
  const handleHomeClick = () => {
    if (onGoHome) {
      onGoHome();
      return;
    }
    if (typeof window !== "undefined") {
      window.history.pushState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  };

  return (
    <header className="relative bg-gradient-to-b from-[#DFF2DB]/65 to-[#F8FBF9] border-b border-[#2E8B57]/15 pt-safe">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-2.5 grid grid-cols-3 items-center gap-2">
        <div className="flex items-center justify-start min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white hover:bg-[#FFF7EB] border border-[#E5E7EB] text-[#0F5E2E] flex items-center justify-center shadow-sm transition shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleHomeClick}
              aria-label="FasalKavach Home"
              title="Home"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white hover:bg-[#DFF2DB]/60 border border-[#E5E7EB] flex items-center justify-center shadow-sm transition shrink-0"
            >
              <ShieldEmblem className="w-6 h-6 sm:w-7 sm:h-7" variant="light" />
            </button>
          )}
        </div>

        <div className="flex justify-center min-w-0">
          <FasalKavachLogo size="sm" variant="light" showIcon={false} />
        </div>

        <div className="flex items-center justify-end gap-1.5 sm:gap-2 min-w-0">
          {!isOnline && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFF7EB] border border-[#FEC84B] text-[11px] font-bold text-[#92400E]">
              <WifiOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}
          {canInstall && !isInstalled && onPromptInstall && (
            <button
              type="button"
              onClick={onPromptInstall}
              className="min-h-[40px] px-3 rounded-xl bg-[#DFF2DB] hover:bg-[#2E8B57]/20 text-xs font-bold text-[#0F5E2E] inline-flex items-center gap-1 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}
          {rightSlot}
        </div>
      </div>
    </header>
  );
}
