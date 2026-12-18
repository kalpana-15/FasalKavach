import React, { useState } from "react";
import { ArrowRight, Phone, PlusCircle, UserCheck, X } from "lucide-react";
import { formatDisplayPhone, normalizePhone10 } from "../../utils/routing";
import { PastoralBottomHills, PastoralTopBar } from "../ui/PastoralChrome";

export default function PhoneLoginScreen({
  plots,
  initialPhone = "",
  rememberedAccounts = [],
  onForgetPhone,
  onBack,
  onLoginSuccess,
  onGoRegister,
  isOnline,
}) {
  const [phone, setPhone] = useState(normalizePhone10(initialPhone));
  const [notFoundMsg, setNotFoundMsg] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    const ten = normalizePhone10(phone);
    if (ten.length !== 10) {
      setNotFoundMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    const matches = plots.filter((p) => normalizePhone10(p.phone_number) === ten);
    if (matches.length === 0) {
      setNotFoundMsg("No farm is registered with this number yet. You can register your plot below.");
      return;
    }
    setNotFoundMsg("");
    onLoginSuccess(ten);
  };

  return (
    <div className="min-h-screen overflow-y-auto bg-gradient-to-b from-[#DFF2DB]/35 via-[#F8FBF9] to-[#FFFFFF] flex flex-col">
      <PastoralTopBar onBack={onBack} isOnline={isOnline} />

      <main className="flex-1 flex items-center justify-center px-4 py-5 sm:py-8">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E7EB] p-4 sm:p-6 shadow-[0_8px_28px_-8px_rgba(15,94,46,0.1)] space-y-4">
          <div className="space-y-1">
            <h1 className="font-display text-lg sm:text-2xl font-extrabold text-[#0F2E1A]">
              Already Registered
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] font-devanagari">
              अपना 10 अंकों का मोबाइल नंबर दर्ज करें — कोई पासवर्ड आवश्यक नहीं
            </p>
          </div>

          {/* Previously Logged-In / Registered Account(s) Quick Continue */}
          {rememberedAccounts.length > 0 && (
            <div className="rounded-2xl bg-[#DFF2DB]/65 border border-[#2E8B57]/35 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F5E2E] font-devanagari">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>Previously logged in · पिछला खाता जारी रखें?</span>
              </div>

              <div className="space-y-2">
                {rememberedAccounts.map((acc) => (
                  <div
                    key={acc.phone}
                    className="rounded-xl bg-white border border-[#2E8B57]/25 p-3 flex items-center justify-between gap-2 shadow-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#0F2E1A] truncate">
                        {acc.farmerName}
                      </p>
                      <p className="text-xs font-semibold text-[#475569]">
                        {formatDisplayPhone(acc.phone)} · {acc.plotCount}{" "}
                        {acc.plotCount === 1 ? "plot" : "plots"}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoginSuccess(acc.phone)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#0F5E2E] hover:bg-[#2E8B57] text-white text-xs font-bold inline-flex items-center gap-1 transition"
                      >
                        <span>Continue</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      {onForgetPhone && (
                        <button
                          type="button"
                          onClick={() => onForgetPhone(acc.phone)}
                          aria-label={`Remove ${acc.phone}`}
                          title="Use another number"
                          className="w-8 h-8 rounded-lg text-slate-400 hover:text-[#E8503E] hover:bg-[#FEF2F2] flex items-center justify-center transition"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rememberedAccounts.length > 0 && (
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              <span className="h-[1px] flex-1 bg-[#E5E7EB]" />
              <span>Or use another number</span>
              <span className="h-[1px] flex-1 bg-[#E5E7EB]" />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs sm:text-sm font-bold text-[#0F2E1A] mb-1.5">
                Mobile Number / मोबाइल नंबर
              </label>
              <div className="flex items-center rounded-xl border border-[#E5E7EB] bg-[#FFF7EB]/45 px-3.5 focus-within:ring-2 focus-within:ring-[#2E8B57] focus-within:bg-white">
                <Phone className="w-4 h-4 text-[#0F5E2E] mr-2 shrink-0" />
                <span className="text-sm font-bold text-[#475569] pr-2.5 border-r border-[#E5E7EB]">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  value={phone}
                  onChange={(e) => {
                    setPhone(normalizePhone10(e.target.value));
                    setNotFoundMsg("");
                  }}
                  placeholder="Enter 10-digit number"
                  className="w-full min-h-[46px] bg-transparent pl-3 text-base font-bold text-[#0F2E1A] placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>

            {notFoundMsg && (
              <div className="rounded-xl bg-[#FFF7EB] border border-[#FEC84B] px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#92400E]">
                {notFoundMsg}
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[46px] sm:min-h-[50px] px-4 rounded-xl bg-[#0F5E2E] hover:bg-[#2E8B57] text-white text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              <span>View My Farms &amp; Alerts</span>
              <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </form>

          <div className="pt-3 border-t border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => onGoRegister(normalizePhone10(phone))}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#DFF2DB]/70 hover:bg-[#DFF2DB] text-[#0F5E2E] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition"
            >
              <PlusCircle className="w-4 h-4" />
              <span>New Farmer? Register Farm Details</span>
            </button>
          </div>
        </div>
      </main>

      <PastoralBottomHills />
    </div>
  );
}
