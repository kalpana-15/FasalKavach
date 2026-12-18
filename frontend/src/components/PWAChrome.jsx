import React from "react";
import {
  Download,
  RefreshCw,
  WifiOff,
  X,
  Share,
  PlusSquare,
  MapPin,
  Sliders,
  UserPlus,
  ClipboardCheck,
  Camera,
  Smartphone,
} from "lucide-react";

export function OfflineBanner({ isOnline }) {
  if (isOnline) return null;
  return (
    <div className="bg-[#FFFBEB] border-b border-amber-200 px-4 py-2 text-xs text-[#D97706]">
      <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 text-center font-semibold">
        <WifiOff className="w-4 h-4 shrink-0" />
        <span>
          Offline Mode: Saved plots and advisories remain available on this device.
        </span>
      </div>
    </div>
  );
}

export function UpdateToast({ updateAvailable, onApplyUpdate }) {
  if (!updateAvailable) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm rounded-2xl bg-white border border-[#E5E7EB] p-3.5 shadow-lg flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-[#DFF2DB] text-[#2E8B57] flex items-center justify-center shrink-0">
        <RefreshCw className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold text-[#0F2E1A]">App update ready</p>
        <p className="text-[11px] text-[#475569]">
          Reload for the latest FasalKavach updates.
        </p>
      </div>
      <button
        type="button"
        onClick={onApplyUpdate}
        className="min-h-[40px] px-3 rounded-xl bg-[#0F5E2E] hover:bg-[#0F5E2E] text-xs font-bold text-white shrink-0 transition"
      >
        Update
      </button>
    </div>
  );
}

export function InstallBanner({ show, onInstall, onDismiss }) {
  if (!show) return null;
  return (
    <div className="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-5 md:max-w-sm z-40 rounded-2xl bg-white border border-[#E5E7EB] p-3.5 shadow-lg flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#0F5E2E] flex items-center justify-center shrink-0">
        <Smartphone className="w-5 h-5 text-white" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold text-[#0F2E1A]">Install FasalKavach App</p>
        <p className="text-[11px] text-[#475569]">
          Quick home-screen launch &amp; offline village risk access.
        </p>
      </div>
      <button
        type="button"
        onClick={onInstall}
        className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-xl bg-[#0F5E2E] hover:bg-[#0F5E2E] text-xs font-bold text-white shrink-0 transition"
      >
        <Download className="w-3.5 h-3.5" />
        Install
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss install prompt"
        className="p-1.5 text-[#475569] hover:text-[#0F2E1A] transition"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function IosInstallModal({ isOpen, onClose }) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 bg-[#0F2E1A]/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E5E7EB] p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#0F2E1A]">
            Add FasalKavach to Home Screen
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#DFF2DB]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <ol className="space-y-3 text-xs text-[#475569]">
          <li className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#DFF2DB] text-[#2E8B57] font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span>
              Tap the <Share className="inline w-3.5 h-3.5 text-[#2E8B57] mx-0.5" /> <strong>Share</strong> button in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#DFF2DB] text-[#2E8B57] font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span>
              Scroll down and tap <PlusSquare className="inline w-3.5 h-3.5 text-[#2E8B57] mx-0.5" /> <strong>Add to Home Screen</strong>.
            </span>
          </li>
        </ol>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] rounded-xl bg-[#0F5E2E] hover:bg-[#0F5E2E] text-sm font-bold text-white transition"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

const NAV_ITEMS = [
  { id: "monitor", label: "Monitor", icon: MapPin },
  { id: "simulator", label: "4 PM Sim", icon: Sliders },
  { id: "onboard", label: "Onboard", icon: UserPlus },
  { id: "calibrate", label: "Calibrate", icon: ClipboardCheck },
];

export function MobileBottomNav({ activeTab, onChangeTab, onOpenTriage }) {
  return (
    <nav
      aria-label="Mobile App Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur border-t border-slate-800 pb-safe"
    >
      <div className="grid grid-cols-5 h-16 px-1">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChangeTab(id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition ${
                active ? "text-emerald-400" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? "stroke-[2.4]" : ""}`} />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenTriage}
          className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-teal-300 hover:text-white transition"
        >
          <Camera className="w-5 h-5" />
          <span>Leaf AI</span>
        </button>
      </div>
    </nav>
  );
}
