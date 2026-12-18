import React from "react";
import { ArrowRight, Sprout, Users } from "lucide-react";
import { FasalKavachLogo, PastoralBottomHills } from "../ui/PastoralChrome";

export default function SplashScreen({ onSelectFarmer, onSelectSarpanch, onOpenSarpanchDashboard }) {
  return (
    <div className="min-h-screen overflow-y-auto bg-gradient-to-b from-[#DFF2DB]/65 via-[#F8FBF9] to-[#FFFFFF] flex flex-col">
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-lg text-center space-y-5 sm:space-y-7">
          {/* Centered Brand Logo & Tagline */}
          <div className="space-y-2 sm:space-y-3">
            <FasalKavachLogo
              size="lg"
              variant="light"
              showTagline
              tagline="Aapki Fasal, Hamara Suraksha Saathi"
            />
            <h1 className="font-display text-xl sm:text-3xl font-extrabold text-[#0F2E1A] pt-1">
              Protect Your Winter Crops
            </h1>
            <p className="text-xs sm:text-base text-[#475569] font-devanagari max-w-md mx-auto leading-relaxed">
              शाम 4 बजे गाँव-स्तर पर पाला और झुलसा रोग की सटीक आवाज़ व SMS चेतावनी
            </p>
          </div>

          {/* Two Clean Role Selection Cards */}
          <div className="space-y-3 text-left">
            <button
              type="button"
              onClick={onSelectFarmer}
              className="w-full min-h-[70px] sm:min-h-[82px] p-3.5 sm:p-5 rounded-2xl bg-white hover:bg-[#FFF7EB] border border-[#E5E7EB] hover:border-[#2E8B57]/45 shadow-[0_4px_20px_-6px_rgba(15,94,46,0.1)] flex items-center gap-3 sm:gap-4 transition group"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0 group-hover:bg-white transition">
                <Sprout className="w-5 h-5 sm:w-6 sm:h-6 stroke-[1.9]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-display text-sm sm:text-lg font-bold text-[#0F2E1A] leading-snug">
                  I&apos;m a Farmer (Individual / Family)
                </p>
                <p className="text-xs sm:text-sm text-[#475569] font-devanagari mt-0.5 leading-snug">
                  मैं किसान हूँ — अपने या परिवार के खेत की सुरक्षा देखें
                </p>
              </div>
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={onSelectSarpanch}
              className="w-full min-h-[70px] sm:min-h-[82px] p-3.5 sm:p-5 rounded-2xl bg-white hover:bg-[#FFF7EB] border border-[#E5E7EB] hover:border-[#2E8B57]/45 shadow-[0_4px_20px_-6px_rgba(15,94,46,0.1)] flex items-center gap-3 sm:gap-4 transition group"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-[#DFF2DB] text-[#2E8B57] flex items-center justify-center shrink-0 group-hover:bg-white transition">
                <Users className="w-5 h-5 sm:w-6 sm:h-6 stroke-[1.9]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-display text-sm sm:text-lg font-bold text-[#0F2E1A] leading-snug">
                  I&apos;m a Sarpanch (Community Leader)
                </p>
                <p className="text-xs sm:text-sm text-[#475569] font-devanagari mt-0.5 leading-snug">
                  मैं सरपंच / ग्राम प्रमुख हूँ — गाँव के किसानों का प्रबंधन करें
                </p>
              </div>
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0">
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            </button>
          </div>

          <div className="pt-1 space-y-1.5">
            <button
              type="button"
              onClick={onOpenSarpanchDashboard}
              className="min-h-[44px] px-3 text-xs sm:text-sm font-semibold text-[#0F5E2E] hover:text-[#2E8B57] hover:underline transition"
            >
              Already a registered Sarpanch? Open Village Dashboard →
            </button>
            <p className="text-[11px] sm:text-xs font-medium text-[#2E8B57]">
              Aapki Fasal, Hamara Suraksha Saathi · Samay Par Suchna, Surakshit Fasal
            </p>
          </div>
        </div>
      </main>

      <PastoralBottomHills />
    </div>
  );
}
