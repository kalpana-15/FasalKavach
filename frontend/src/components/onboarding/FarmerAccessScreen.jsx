import React from "react";
import { ArrowRight, Plus, User, UserCheck } from "lucide-react";
import { formatDisplayPhone } from "../../utils/routing";
import {
  FarmerHeroIllustration,
  PastoralBottomHills,
  PastoralTopBar,
} from "../ui/PastoralChrome";

export default function FarmerAccessScreen({
  onBack,
  onNewFarmer,
  onAlreadyRegistered,
  rememberedAccounts = [],
  onQuickContinue,
  isOnline,
  canInstall,
  isInstalled,
  onPromptInstall,
}) {
  const latestAccount = rememberedAccounts[0] || null;

  return (
    <div className="min-h-screen overflow-y-auto bg-gradient-to-b from-[#DFF2DB]/35 via-[#F8FBF9] to-[#FFFFFF] flex flex-col">
      <PastoralTopBar
        onBack={onBack}
        isOnline={isOnline}
        canInstall={canInstall}
        isInstalled={isInstalled}
        onPromptInstall={onPromptInstall}
      />

      <main className="flex-1 flex items-center justify-center px-4 py-5 sm:py-8">
        <div className="w-full max-w-lg text-center space-y-4 sm:space-y-6">
          <FarmerHeroIllustration />

          <div className="space-y-1">
            <h1 className="font-display text-xl sm:text-3xl font-extrabold text-[#0F2E1A]">
              Farmer Access
            </h1>
            <p className="text-base sm:text-xl font-bold text-[#0F5E2E] font-devanagari">
              किसान के लिए
            </p>
            <p className="text-xs sm:text-base text-[#475569] max-w-md mx-auto pt-0.5 leading-relaxed">
              Continue as a farmer to register your farm, get weather alerts and protect your crops.
            </p>
          </div>

          <div className="space-y-3 text-left pt-1">
            {latestAccount && onQuickContinue && (
              <button
                type="button"
                onClick={() => onQuickContinue(latestAccount.phone)}
                className="w-full min-h-[70px] sm:min-h-[82px] p-3.5 sm:p-5 rounded-2xl bg-[#DFF2DB]/75 hover:bg-[#DFF2DB] border border-[#2E8B57]/45 shadow-[0_4px_20px_-6px_rgba(15,94,46,0.12)] flex items-center gap-3 sm:gap-4 transition"
              >
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-[#0F5E2E] text-white flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2]" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-display text-sm sm:text-lg font-bold text-[#0F2E1A] truncate">
                    Continue as {latestAccount.farmerName}
                  </p>
                  <p className="text-xs sm:text-sm text-[#0F5E2E] font-semibold mt-0.5 leading-snug">
                    {formatDisplayPhone(latestAccount.phone)} · {latestAccount.plotCount}{" "}
                    {latestAccount.plotCount === 1 ? "plot" : "plots"}
                  </p>
                </div>
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white text-[#0F5E2E] flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={onNewFarmer}
              className="w-full min-h-[70px] sm:min-h-[82px] p-3.5 sm:p-5 rounded-2xl bg-[#FFF7EB] hover:bg-[#DFF2DB]/60 border border-[#FEC84B]/55 shadow-[0_4px_20px_-6px_rgba(15,94,46,0.08)] flex items-center gap-3 sm:gap-4 transition"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white text-[#0F5E2E] border border-[#2E8B57]/25 flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-display text-sm sm:text-lg font-bold text-[#0F2E1A]">
                  New Farmer
                </p>
                <p className="text-xs sm:text-sm text-[#475569] mt-0.5 leading-snug">
                  Register your mobile number and add your farm details.
                </p>
              </div>
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white text-[#0F5E2E] flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={onAlreadyRegistered}
              className="w-full min-h-[70px] sm:min-h-[82px] p-3.5 sm:p-5 rounded-2xl bg-white hover:bg-[#DFF2DB]/45 border border-[#E5E7EB] shadow-[0_4px_20px_-6px_rgba(15,94,46,0.08)] flex items-center gap-3 sm:gap-4 transition"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-[#DFF2DB] text-[#2E8B57] flex items-center justify-center shrink-0">
                <User className="w-5 h-5 sm:w-6 sm:h-6 stroke-[1.9]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-display text-sm sm:text-lg font-bold text-[#0F2E1A]">
                  Already Registered
                </p>
                <p className="text-xs sm:text-sm text-[#475569] mt-0.5 leading-snug">
                  Enter your mobile number to view your farms and alerts.
                </p>
              </div>
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            </button>
          </div>
        </div>
      </main>

      <PastoralBottomHills />
    </div>
  );
}
