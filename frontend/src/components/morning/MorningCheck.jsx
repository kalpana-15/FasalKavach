import React, { useMemo, useState } from "react";
import { Check, CheckCircle2, ShieldCheck, Snowflake } from "lucide-react";
import { submitGroundTruthFeedback } from "../../services/api";
import { normalizePhone10 } from "../../utils/routing";

const DIALECT_QUESTIONS = {
  hindi: {
    question: "क्या आज सुबह पत्तियों पर पाला दिखा?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostBtn: "पाला दिखा · Frost Seen",
    safeBtn: "फसल सुरक्षित · Crop Safe",
    irrigation: "मैंने कल शाम हल्की सिंचाई की थी।",
    irrigationEn: "Evening Irrigation Done?",
    saveBtn: "रिपोर्ट सेव करें · Save Ground Truth",
    thankYouTitle: "धन्यवाद! आपके गाँव का मौसम पूर्वानुमान अपडेट हो गया है।",
    thankYouSub: "Thank you! Your village forecast is now updated.",
  },
  bhojpuri: {
    question: "का आज बिहाने पत्ता पर पाला लउकल?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostBtn: "पाला लउकल · Frost Seen",
    safeBtn: "फसल सुरक्षित बा · Crop Safe",
    irrigation: "हम काल्ह साँझ के हल्का सिंचाई कइले रहीं।",
    irrigationEn: "Evening Irrigation Done?",
    saveBtn: "रिपोर्ट सेव करीं · Save Ground Truth",
    thankYouTitle: "धन्यवाद! रउआ गाँव के मौसम जानकारी अपडेट हो गइल।",
    thankYouSub: "Thank you! Your village forecast is now updated.",
  },
  maithili: {
    question: "की आइ भोर पात पर पाला देखल गेल?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostBtn: "पाला देखल गेल · Frost Seen",
    safeBtn: "फसल सुरक्षित अछि · Crop Safe",
    irrigation: "हम काल्हि सांझ हल्का पटवन कएने छलहुँ।",
    irrigationEn: "Evening Irrigation Done?",
    saveBtn: "रिपोर्ट सेव करू · Save Ground Truth",
    thankYouTitle: "धन्यवाद! अहाँक गामक मौसम पूर्वानुमान अपडेट भऽ गेल।",
    thankYouSub: "Thank you! Your village forecast is now updated.",
  },
  english: {
    question: "Did you see frost on the leaves this morning?",
    subtitle: "Morning verification helps improve your village forecast.",
    frostBtn: "Frost Seen on Leaves",
    safeBtn: "Crop Safe",
    irrigation: "Evening Irrigation Done?",
    irrigationEn: "I completed light irrigation last evening.",
    saveBtn: "Save Ground Truth",
    thankYouTitle: "Thank you! Your village forecast is now updated.",
    thankYouSub: "No further action needed today.",
  },
};

export default function MorningCheck({
  plots,
  clusterOffsets,
  routePhone,
  routePlotId,
  selectedPlotId,
  farmerPhone,
  onFeedbackRecorded,
}) {
  const targetPlots = useMemo(() => {
    if (routePlotId) {
      const byId = plots.find((p) => p.plot_id === routePlotId);
      if (byId) return [byId];
    }
    const phoneFilter = normalizePhone10(routePhone || farmerPhone);
    if (phoneFilter) {
      const byPhone = plots.filter(
        (p) => normalizePhone10(p.phone_number) === phoneFilter
      );
      if (byPhone.length > 0) return byPhone;
    }
    const fallback = plots.find((p) => p.plot_id === selectedPlotId) || plots[0];
    return fallback ? [fallback] : [];
  }, [plots, routePlotId, routePhone, farmerPhone, selectedPlotId]);

  const [selections, setSelections] = useState({});
  const [irrigationDone, setIrrigationDone] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);

  if (targetPlots.length === 0) return null;

  const isMultiPlot = targetPlots.length > 1;
  const primaryPlot = targetPlots[0];
  const dialect = (primaryPlot.dialect || "hindi").toLowerCase();
  const copy = DIALECT_QUESTIONS[dialect] || DIALECT_QUESTIONS.hindi;

  const allSelected = targetPlots.every((p) => Boolean(selections[p.plot_id]));

  const handleSelectOutcome = (plotId, outcome) => {
    setSelections((prev) => ({ ...prev, [plotId]: outcome }));
  };

  const handleSaveGroundTruth = async () => {
    if (!allSelected) return;
    setSubmitting(true);

    // Maintain running cluster state across multiple plots in same cluster
    const clusterMap = new Map(clusterOffsets.map((c) => [c.cluster_id, { ...c }]));

    for (const plot of targetPlots) {
      const outcome = selections[plot.plot_id];
      const activeCluster = clusterMap.get(plot.cluster_id) || {
        cluster_id: plot.cluster_id,
        delta_local: 0,
        consecutive_false_positives: 0,
        estimated_savings_inr: 0,
      };
      const res = await submitGroundTruthFeedback({
        plot,
        outcome,
        irrigationDone,
        previousAlert: plot.evaluation?.risk_level || "CRITICAL_FROST",
        clusterOffset: activeCluster,
      });
      clusterMap.set(plot.cluster_id, res.cluster_offset);
      onFeedbackRecorded(res);
    }

    setSubmitting(false);
    setSaved(true);
  };

  return (
    <div className="min-h-[calc(100vh-105px)] bg-[#F3F6F4] text-[#1E293B] flex items-start sm:items-center justify-center px-4 py-8">
      <div className="w-full max-w-xl">
        {saved ? (
          <div className="bg-white rounded-3xl p-7 text-center shadow-[0_10px_35px_-10px_rgba(20,83,45,0.14)] space-y-4">
            <div className="w-16 h-16 rounded-full bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-10 h-10" />
            </div>
            <h1 className="text-2xl font-extrabold text-[#1E293B] font-devanagari leading-snug">
              {copy.thankYouTitle}
            </h1>
            <p className="text-base font-medium text-slate-600">
              {copy.thankYouSub}
            </p>
            <button
              type="button"
              onClick={() => {
                setSelections({});
                setSaved(false);
              }}
              className="min-h-[48px] px-6 rounded-2xl bg-[#F0F5F2] hover:bg-[#E2EDE6] text-base font-bold text-[#14532D] transition"
            >
              Submit Another Check
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-[0_10px_35px_-10px_rgba(20,83,45,0.14)] space-y-5">
            {/* Header & Question */}
            <div className="border-b border-[#E5EBE7] pb-4 space-y-1.5">
              {!isMultiPlot ? (
                <>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#166534]">
                    {primaryPlot.village}, {primaryPlot.district}
                  </p>
                  <h1 className="text-xl font-extrabold text-[#1E293B]">
                    {primaryPlot.farmer_name} · {primaryPlot.crop_type}
                  </h1>
                </>
              ) : (
                <>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#166534]">
                    {primaryPlot.village}, {primaryPlot.district} · {targetPlots.length} Plots
                  </p>
                  <h1 className="text-xl font-extrabold text-[#1E293B]">
                    Morning Verification Checklist
                  </h1>
                </>
              )}
              <p className="text-xl font-extrabold text-[#1E293B] font-devanagari pt-1">
                {copy.question}
              </p>
              {copy.subtitle && (
                <p className="text-sm font-medium text-slate-600">{copy.subtitle}</p>
              )}
            </div>

            {/* Branch A: Single Plot Screen vs Branch B: Unified Multi-Plot Checklist */}
            {!isMultiPlot ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => handleSelectOutcome(primaryPlot.plot_id, "FROST_SEEN")}
                  className={`min-h-[76px] px-5 py-4 rounded-2xl border-2 text-lg font-extrabold inline-flex items-center justify-center gap-3 transition font-devanagari ${
                    selections[primaryPlot.plot_id] === "FROST_SEEN"
                      ? "bg-[#DC2626] border-[#DC2626] text-white shadow-md"
                      : "bg-[#FEF2F2] border-[#DC2626]/50 text-[#DC2626] hover:border-[#DC2626]"
                  }`}
                >
                  <Snowflake className="w-7 h-7 shrink-0" />
                  <span>{copy.frostBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectOutcome(primaryPlot.plot_id, "CROP_SAFE")}
                  className={`min-h-[76px] px-5 py-4 rounded-2xl border-2 text-lg font-extrabold inline-flex items-center justify-center gap-3 transition font-devanagari ${
                    selections[primaryPlot.plot_id] === "CROP_SAFE"
                      ? "bg-[#16A34A] border-[#16A34A] text-white shadow-md"
                      : "bg-[#F0FDF4] border-[#16A34A]/50 text-[#16A34A] hover:border-[#16A34A]"
                  }`}
                >
                  <ShieldCheck className="w-7 h-7 shrink-0" />
                  <span>{copy.safeBtn}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {targetPlots.map((p) => {
                  const chosen = selections[p.plot_id];
                  return (
                    <div
                      key={p.plot_id}
                      className="rounded-2xl bg-[#F0F5F2] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-base font-extrabold text-[#1E293B]">
                          {p.farmer_name} · {p.crop_type}
                        </span>
                        {chosen && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#14532D]">
                            <Check className="w-3.5 h-3.5" />
                            Selected
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleSelectOutcome(p.plot_id, "FROST_SEEN")}
                          className={`min-h-[52px] px-3 rounded-xl border-2 text-sm font-extrabold inline-flex items-center justify-center gap-2 transition ${
                            chosen === "FROST_SEEN"
                              ? "bg-[#DC2626] border-[#DC2626] text-white shadow-sm"
                              : "bg-white border-[#DC2626]/40 text-[#DC2626] hover:border-[#DC2626]"
                          }`}
                        >
                          <Snowflake className="w-4 h-4 shrink-0" />
                          <span>Frost Seen</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSelectOutcome(p.plot_id, "CROP_SAFE")}
                          className={`min-h-[52px] px-3 rounded-xl border-2 text-sm font-extrabold inline-flex items-center justify-center gap-2 transition ${
                            chosen === "CROP_SAFE"
                              ? "bg-[#16A34A] border-[#16A34A] text-white shadow-sm"
                              : "bg-white border-[#16A34A]/40 text-[#16A34A] hover:border-[#16A34A]"
                          }`}
                        >
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>Crop Safe</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Checkbox: Evening Irrigation Done? */}
            <label className="min-h-[54px] rounded-2xl bg-[#F0F5F2] px-4 py-3 flex items-center gap-3.5 cursor-pointer hover:bg-[#E2EDE6] transition">
              <input
                type="checkbox"
                checked={irrigationDone}
                onChange={(e) => setIrrigationDone(e.target.checked)}
                className="w-6 h-6 rounded border-slate-400 text-[#16A34A] focus:ring-[#16A34A] shrink-0"
              />
              <div>
                <span className="block text-base font-bold text-[#1E293B] font-devanagari">
                  {copy.irrigation}
                </span>
                {copy.irrigationEn && (
                  <span className="block text-xs font-semibold text-slate-600">
                    {copy.irrigationEn}
                  </span>
                )}
              </div>
            </label>

            {/* Save Ground Truth */}
            <button
              type="button"
              disabled={!allSelected || submitting}
              onClick={handleSaveGroundTruth}
              className="w-full min-h-[56px] px-5 rounded-2xl bg-[#14532D] hover:bg-[#166534] text-white text-base sm:text-lg font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-45 font-devanagari"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{submitting ? "Saving..." : copy.saveBtn}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
