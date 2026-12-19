import React, { useState } from "react";
import { MapPin, PlusCircle, Search, Crosshair, CheckCircle2 } from "lucide-react";
import { lookupPinCode, registerNewPlot } from "../services/api";

export default function OnboardingForm({
  allPlots,
  clusterOffsets,
  draftCoords,
  pinAdjustMode,
  onTogglePinAdjust,
  onSetDraftCoords,
  onPlotCreated,
  embedded = false,
}) {
  const [form, setForm] = useState({
    farmer_name: "",
    phone_number: "+91",
    pin_code: "801302",
    village: "Hilsa",
    district: "Nalanda",
    state: "Bihar",
    crop_type: "Potato",
    growth_stage: "Tuber/Pod",
    area_value: "1.5",
    area_unit: "bigha",
    dialect: "hindi",
  });
  const [pinStatus, setPinStatus] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdBanner, setCreatedBanner] = useState(null);

  const handlePinLookup = async () => {
    setLookingUp(true);
    setPinStatus(null);
    const geo = await lookupPinCode(form.pin_code);
    setForm((prev) => ({
      ...prev,
      village: geo.village,
      district: geo.district,
      state: geo.state,
    }));
    onSetDraftCoords({ latitude: geo.latitude, longitude: geo.longitude });

    if (geo.isFallback) {
      setPinStatus({
        type: "fallback",
        message: `Used local block centroid (${geo.source}). You can refine the exact plot pin on the map.`,
      });
      if (!pinAdjustMode) onTogglePinAdjust(true);
    } else {
      setPinStatus({
        type: "resolved",
        message: `Resolved ${geo.village}, ${geo.district} (${geo.latitude}, ${geo.longitude})`,
      });
    }
    setLookingUp(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.farmer_name.trim() || !form.phone_number.trim()) return;
    setSubmitting(true);
    const coords = draftCoords || { latitude: 25.3182, longitude: 85.2804 };
    const result = await registerNewPlot(
      {
        ...form,
        latitude: coords.latitude,
        longitude: coords.longitude,
      },
      allPlots,
      clusterOffsets
    );
    setSubmitting(false);
    onTogglePinAdjust(false);
    onPlotCreated(result.plot);
    setCreatedBanner(
      `Registered ${result.plot.farmer_name}'s ${result.plot.crop_type} plot — Baseline Risk: ${result.evaluation.risk_level}`
    );
    setForm((prev) => ({ ...prev, farmer_name: "", phone_number: "+91" }));
  };

  return (
    <div
      className={
        embedded
          ? "pt-2"
          : "bg-[#101318] border border-[#1E242B] rounded-2xl p-4 sm:p-5 shadow-[0_10px_30px_-14px_rgba(0,0,0,0.65)]"
      }
    >
      {!embedded && (
        <div className="flex items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <PlusCircle className="w-4 h-4 text-[#34D399]" />
              Register New Farm Plot
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Add a farm plot &amp; run an instant baseline microclimate check
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">
              Farmer Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Mohan Mahto"
              value={form.farmer_name}
              onChange={(e) => setForm({ ...form, farmer_name: e.target.value })}
              className="w-full rounded-xl bg-[#0B0D11] border border-[#262E37] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#475569] focus:outline-none focus:border-[#34D399]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">
              Phone (Shared Household Supported)
            </label>
            <input
              type="tel"
              required
              placeholder="+919835011201"
              value={form.phone_number}
              onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
              className="w-full rounded-xl bg-[#0B0D11] border border-[#262E37] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#475569] focus:outline-none focus:border-[#34D399]"
            />
          </div>
        </div>

        {/* PIN Code + Fallback Lookup */}
        <div>
          <label className="block text-xs font-medium text-[#D4D4D8] mb-1">
            Village PIN Code (with Rural Block Centroid Fallback)
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              maxLength={6}
              value={form.pin_code}
              onChange={(e) => setForm({ ...form, pin_code: e.target.value })}
              placeholder="801302"
              className="w-32 rounded-xl bg-[#0B0D11] border border-[#262E37] px-3 py-2 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
            />
            <button
              type="button"
              onClick={handlePinLookup}
              disabled={lookingUp}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171B22] hover:bg-[#1F242D] text-xs font-semibold text-[#E4E4E7] border border-[#262E37] transition"
            >
              <Search className="w-3.5 h-3.5 text-[#34D399]" />
              {lookingUp ? "Looking up..." : "Lookup PIN"}
            </button>
            <button
              type="button"
              onClick={() => onTogglePinAdjust(!pinAdjustMode)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                pinAdjustMode
                  ? "bg-[#10B981]/20 text-[#6EE7B7] border-[#10B981]/40"
                  : "bg-[#171B22] hover:bg-[#1F242D] text-[#D4D4D8] border-[#262E37]"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {pinAdjustMode ? "Done Adjusting" : "Adjust Map Pin"}
            </button>
          </div>
          <div className="mt-1.5 text-[11px] text-[#9CA3AF] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
            <span>
              {form.village}, {form.district} ({draftCoords?.latitude ?? 25.3182},{" "}
              {draftCoords?.longitude ?? 85.2804})
            </span>
          </div>
          {pinStatus && (
            <p
              className={`mt-1 text-[11px] ${
                pinStatus.type === "fallback" ? "text-[#FDE68A]" : "text-[#6EE7B7]"
              }`}
            >
              {pinStatus.message}
            </p>
          )}
        </div>

        {/* Crop, Stage, Area, Dialect */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">Crop</label>
            <select
              value={form.crop_type}
              onChange={(e) => setForm({ ...form, crop_type: e.target.value })}
              className="w-full rounded-xl bg-[#0B0D11] border border-[#262E37] px-2.5 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
            >
              <option value="Potato">Potato (आलू)</option>
              <option value="Mustard">Mustard (सरसों)</option>
              <option value="Tomato">Tomato (टमाटर)</option>
              <option value="Peas">Peas (मटर)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">Stage</label>
            <select
              value={form.growth_stage}
              onChange={(e) => setForm({ ...form, growth_stage: e.target.value })}
              className="w-full rounded-xl bg-[#0B0D11] border border-[#262E37] px-2.5 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
            >
              <option value="Seedling">Seedling</option>
              <option value="Vegetative">Vegetative</option>
              <option value="Flowering">Flowering</option>
              <option value="Tuber/Pod">Tuber/Pod</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">Area</label>
            <div className="flex">
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={form.area_value}
                onChange={(e) => setForm({ ...form, area_value: e.target.value })}
                className="w-1/2 rounded-l-xl bg-[#0B0D11] border border-[#262E37] px-2 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
              />
              <select
                value={form.area_unit}
                onChange={(e) => setForm({ ...form, area_unit: e.target.value })}
                className="w-1/2 rounded-r-xl bg-[#171B22] border-y border-r border-[#262E37] px-1 py-2 text-xs text-[#E4E4E7]"
              >
                <option value="bigha">Bigha</option>
                <option value="acres">Acres</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#D4D4D8] mb-1">Dialect</label>
            <select
              value={form.dialect}
              onChange={(e) => setForm({ ...form, dialect: e.target.value })}
              className="w-full rounded-xl bg-[#0B0D11] border border-[#262E37] px-2.5 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
            >
              <option value="hindi">Hindi (हिन्दी)</option>
              <option value="bhojpuri">Bhojpuri (भोजपुरी)</option>
              <option value="maithili">Maithili (मैथिली)</option>
              <option value="english">English</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-sm font-bold text-[#052E16] transition disabled:opacity-60"
        >
          {submitting ? "Registering & Running Baseline Check..." : "Register Plot & Run Baseline Check"}
        </button>

        {createdBanner && (
          <div className="rounded-xl bg-[#10B981]/12 border border-[#10B981]/30 px-3 py-2 flex items-center gap-2 text-xs text-[#6EE7B7]">
            <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
            <span>{createdBanner}</span>
          </div>
        )}
      </form>
    </div>
  );
}
