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
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-emerald-400" />
            Zero-Friction Plot Onboarding
          </h2>
          <p className="text-xs text-slate-400">
            Register farm plot into DynamoDB &amp; run instant baseline microclimate check
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Farmer Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g., Mohan Mahto"
              value={form.farmer_name}
              onChange={(e) => setForm({ ...form, farmer_name: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Phone (Shared Household Supported)
            </label>
            <input
              type="tel"
              required
              placeholder="+919835011201"
              value={form.phone_number}
              onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* PIN Code + Fallback Lookup */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Village PIN Code (with Rural Block Centroid Fallback)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={form.pin_code}
              onChange={(e) => setForm({ ...form, pin_code: e.target.value })}
              placeholder="801302"
              className="w-32 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={handlePinLookup}
              disabled={lookingUp}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 transition"
            >
              <Search className="w-3.5 h-3.5 text-emerald-400" />
              {lookingUp ? "Looking up..." : "Lookup PIN"}
            </button>
            <button
              type="button"
              onClick={() => onTogglePinAdjust(!pinAdjustMode)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                pinAdjustMode
                  ? "bg-sky-600 text-white border-sky-400"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {pinAdjustMode ? "Done Adjusting" : "Adjust Map Pin"}
            </button>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              {form.village}, {form.district} ({draftCoords?.latitude ?? 25.3182},{" "}
              {draftCoords?.longitude ?? 85.2804})
            </span>
          </div>
          {pinStatus && (
            <p
              className={`mt-1 text-[11px] ${
                pinStatus.type === "fallback" ? "text-amber-300" : "text-emerald-300"
              }`}
            >
              {pinStatus.message}
            </p>
          )}
        </div>

        {/* Crop, Stage, Area, Dialect */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Crop</label>
            <select
              value={form.crop_type}
              onChange={(e) => setForm({ ...form, crop_type: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="Potato">Potato (आलू)</option>
              <option value="Mustard">Mustard (सरसों)</option>
              <option value="Tomato">Tomato (टमाटर)</option>
              <option value="Peas">Peas (मटर)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Stage</label>
            <select
              value={form.growth_stage}
              onChange={(e) => setForm({ ...form, growth_stage: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
            >
              <option value="Seedling">Seedling</option>
              <option value="Vegetative">Vegetative</option>
              <option value="Flowering">Flowering</option>
              <option value="Tuber/Pod">Tuber/Pod</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Area</label>
            <div className="flex">
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={form.area_value}
                onChange={(e) => setForm({ ...form, area_value: e.target.value })}
                className="w-1/2 rounded-l-xl bg-slate-950 border border-slate-700 px-2 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <select
                value={form.area_unit}
                onChange={(e) => setForm({ ...form, area_unit: e.target.value })}
                className="w-1/2 rounded-r-xl bg-slate-900 border-y border-r border-slate-700 px-1 py-2 text-xs text-slate-200"
              >
                <option value="bigha">Bigha</option>
                <option value="acres">Acres</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Dialect</label>
            <select
              value={form.dialect}
              onChange={(e) => setForm({ ...form, dialect: e.target.value })}
              className="w-full rounded-xl bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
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
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white shadow-lg shadow-emerald-950/50 transition disabled:opacity-60"
        >
          {submitting ? "Registering & Running Baseline Risk Check..." : "Register Plot & Run Baseline Check"}
        </button>

        {createdBanner && (
          <div className="rounded-xl bg-emerald-950/60 border border-emerald-600/40 px-3 py-2 flex items-center gap-2 text-xs text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{createdBanner}</span>
          </div>
        )}
      </form>
    </div>
  );
}
