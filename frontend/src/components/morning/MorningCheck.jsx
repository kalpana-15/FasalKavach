import React, { useMemo, useState } from "react";
import { Check, CheckCircle2, ShieldCheck, Snowflake } from "lucide-react";
import { submitGroundTruthFeedback } from "../../services/api";
import { normalizePhone10 } from "../../utils/routing";
import { PastoralBottomHills, PastoralTopBar } from "../ui/PastoralChrome";

const DIALECT_QUESTIONS = {
  hindi: {
    question: "क्या आज सुबह पत्तियों पर पाला दिखा?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostHi: "पाला दिखा",
    frostEn: "Frost Seen",
    safeHi: "फसल सुरक्षित",
    safeEn: "Crop Safe",
    irrigation: "मैंने कल शाम हल्की सिंचाई की थी।",
    irrigationEn: "Evening irrigation completed",
    selectHint: "ऊपर 'पाला दिखा' या 'फसल सुरक्षित' चुनें",
    saveBtn: "रिपोर्ट सेव करें · Submit Check",
    thankYouTitle: "धन्यवाद! आपके गाँव का मौसम पूर्वानुमान अपडेट हो गया है।",
    thankYouSub: "Thank you! Your village forecast and next advisory are now updated.",
  },
  bhojpuri: {
    question: "का आज बिहाने पत्ता पर पाला लउकल?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostHi: "पाला लउकल",
    frostEn: "Frost Seen",
    safeHi: "फसल सुरक्षित बा",
    safeEn: "Crop Safe",
    irrigation: "हम काल्ह साँझ के हल्का सिंचाई कइले रहीं।",
    irrigationEn: "Evening irrigation completed",
    selectHint: "ऊपर 'पाला लउकल' भा 'फसल सुरक्षित' चुनीं",
    saveBtn: "रिपोर्ट सेव करीं · Submit Check",
    thankYouTitle: "धन्यवाद! रउआ गाँव के मौसम जानकारी अपडेट हो गइल।",
    thankYouSub: "Thank you! Your village forecast and next advisory are now updated.",
  },
  maithili: {
    question: "की आइ भोर पात पर पाला देखल गेल?",
    subtitle: "Did you see frost on the leaves this morning?",
    frostHi: "पाला देखल गेल",
    frostEn: "Frost Seen",
    safeHi: "फसल सुरक्षित अछि",
    safeEn: "Crop Safe",
    irrigation: "हम काल्हि सांझ हल्का पटवन कएने छलहुँ।",
    irrigationEn: "Evening irrigation completed",
    selectHint: "ऊपर 'पाला देखल गेल' वा 'फसल सुरक्षित' चुनू",
    saveBtn: "रिपोर्ट सेव करू · Submit Check",
    thankYouTitle: "धन्यवाद! अहाँक गामक मौसम पूर्वानुमान अपडेट भऽ गेल।",
    thankYouSub: "Thank you! Your village forecast and next advisory are now updated.",
  },
  english: {
    question: "Did you see frost on the leaves this morning?",
    subtitle: "Your reply improves tomorrow's village forecast.",
    frostHi: "Frost Seen",
    frostEn: "Leaves affected",
    safeHi: "Crop Safe",
    safeEn: "Healthy leaves",
    irrigation: "Evening irrigation completed",
    irrigationEn: "I completed light irrigation last evening.",
    selectHint: "Select Frost Seen or Crop Safe above",
    saveBtn: "Submit Check",
    thankYouTitle: "Thank you! Your village forecast is now updated.",
    thankYouSub: "Field response saved for tomorrow's advisory.",
  },
};

export function MorningCheckContent({
  plots,
  clusterOffsets,
  routePhone = "",
  routePlotId = "",
  selectedPlotId = "",
  farmerPhone = "",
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

  const handleSubmit = async () => {
    if (!allSelected) return;
    setSubmitting(true);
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

  if (saved) {
    return (
      <div className="bg-white rounded-2xl border border-[#2E8B57]/40 p-7 text-center shadow-[0_6px_24px_-8px_rgba(15,94,46,0.1)] space-y-4">
        <div className="w-16 h-16 rounded-full bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F2E1A] font-devanagari leading-snug">
          {copy.thankYouTitle}
        </h2>
        <p className="text-sm sm:text-base text-[#475569]">{copy.thankYouSub}</p>
        <button
          type="button"
          onClick={() => {
            setSelections({});
            setSaved(false);
          }}
          className="min-h-[48px] px-6 rounded-xl bg-[#DFF2DB] hover:bg-[#2E8B57]/20 text-sm font-bold text-[#0F5E2E] transition"
        >
          Submit Another Check
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E5E7EB] shadow-[0_6px_24px_-8px_rgba(15,94,46,0.08)] overflow-x-clip">
      <div className="bg-gradient-to-r from-[#DFF2DB]/55 to-[#FFF7EB]/65 border-b border-[#E5E7EB] px-4 sm:px-6 py-4 space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E8B57]">
          Morning Check · {primaryPlot.village}, {primaryPlot.district}
        </p>
        {!isMultiPlot ? (
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F2E1A]">
            {primaryPlot.farmer_name} · {primaryPlot.crop_type}
          </h2>
        ) : (
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F2E1A]">
            Morning Verification ({targetPlots.length} plots)
          </h2>
        )}
        <p className="text-lg sm:text-xl font-extrabold text-[#0F2E1A] font-devanagari pt-1 leading-snug">
          {copy.question}
        </p>
        <p className="text-xs sm:text-sm text-[#475569]">{copy.subtitle}</p>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
      {!isMultiPlot ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSelectOutcome(primaryPlot.plot_id, "FROST_SEEN")}
            className={`min-h-[68px] px-4 py-3.5 rounded-2xl border-2 flex items-center justify-center gap-3 transition font-devanagari ${
              selections[primaryPlot.plot_id] === "FROST_SEEN"
                ? "bg-[#E8503E] border-[#E8503E] text-white shadow-sm"
                : "bg-[#FFF7EB] border-[#E8503E]/60 text-[#E8503E] hover:border-[#E8503E]"
            }`}
          >
            <Snowflake className="w-6 h-6 shrink-0" />
            <span className="text-left">
              <span className="block text-base font-extrabold leading-tight">
                {copy.frostHi}
              </span>
              <span className="block text-xs font-bold opacity-85">{copy.frostEn}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectOutcome(primaryPlot.plot_id, "CROP_SAFE")}
            className={`min-h-[68px] px-4 py-3.5 rounded-2xl border-2 flex items-center justify-center gap-3 transition font-devanagari ${
              selections[primaryPlot.plot_id] === "CROP_SAFE"
                ? "bg-[#0F5E2E] border-[#0F5E2E] text-white shadow-sm"
                : "bg-[#DFF2DB]/70 border-[#2E8B57]/45 text-[#0F5E2E] hover:border-[#2E8B57]"
            }`}
          >
            <ShieldCheck className="w-6 h-6 shrink-0" />
            <span className="text-left">
              <span className="block text-base font-extrabold leading-tight">
                {copy.safeHi}
              </span>
              <span className="block text-xs font-bold opacity-85">{copy.safeEn}</span>
            </span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {targetPlots.map((p) => {
            const chosen = selections[p.plot_id];
            return (
              <div
                key={p.plot_id}
                className="rounded-xl bg-[#FFF7EB]/70 border border-[#E5E7EB] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm sm:text-base font-extrabold text-[#0F2E1A]">
                    {p.farmer_name}
                    {p.land_name ? ` · ${p.land_name}` : ""} · {p.crop_type}
                  </span>
                  {chosen && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F5E2E]">
                      <Check className="w-3.5 h-3.5" />
                      Selected
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSelectOutcome(p.plot_id, "FROST_SEEN")}
                    className={`min-h-[48px] px-3 rounded-xl border text-sm font-extrabold inline-flex items-center justify-center gap-2 transition ${
                      chosen === "FROST_SEEN"
                        ? "bg-[#E8503E] border-[#E8503E] text-white"
                        : "bg-white border-[#E8503E]/55 text-[#E8503E] hover:bg-[#FFF7EB]"
                    }`}
                  >
                    <Snowflake className="w-4 h-4 shrink-0" />
                    <span>Frost Seen</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectOutcome(p.plot_id, "CROP_SAFE")}
                    className={`min-h-[48px] px-3 rounded-xl border text-sm font-extrabold inline-flex items-center justify-center gap-2 transition ${
                      chosen === "CROP_SAFE"
                        ? "bg-[#0F5E2E] border-[#0F5E2E] text-white"
                        : "bg-white border-[#2E8B57]/45 text-[#0F5E2E] hover:bg-[#DFF2DB]/60"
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

      <label className="min-h-[50px] rounded-xl bg-[#DFF2DB]/60 border border-[#2E8B57]/25 px-3.5 py-2.5 flex items-center gap-3 cursor-pointer hover:bg-[#DFF2DB]/85 transition">
        <input
          type="checkbox"
          checked={irrigationDone}
          onChange={(e) => setIrrigationDone(e.target.checked)}
          className="sr-only"
        />
        <span
          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
            irrigationDone
              ? "bg-[#0F5E2E] border-[#0F5E2E] text-white"
              : "bg-white border-[#94A3B8]"
          }`}
        >
          {irrigationDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
        </span>
        <div>
          <span className="block text-sm font-bold text-[#0F2E1A] font-devanagari leading-snug">
            {copy.irrigation}
          </span>
          {copy.irrigationEn && (
            <span className="block text-xs text-[#475569]">{copy.irrigationEn}</span>
          )}
        </div>
      </label>

      <button
        type="button"
        disabled={!allSelected || submitting}
        onClick={handleSubmit}
        className={`w-full min-h-[48px] px-5 rounded-xl text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 transition font-devanagari ${
          allSelected
            ? "bg-[#0F5E2E] hover:bg-[#2E8B57] text-white shadow-sm"
            : "bg-[#F1F5F9] border border-[#E5E7EB] text-[#64748B] cursor-not-allowed"
        }`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>
          {submitting ? "Saving..." : allSelected ? copy.saveBtn : copy.selectHint}
        </span>
      </button>
      </div>
    </div>
  );
}

export default function MorningCheck(props) {
  return (
    <div className="min-h-screen overflow-y-auto bg-gradient-to-b from-[#DFF2DB]/45 via-[#F8FBF9] to-[#FFFFFF] flex flex-col">
      <PastoralTopBar isOnline={props.isOnline} onGoHome={props.onGoHome} />
      <main className="flex-1 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-xl">
          <MorningCheckContent {...props} />
        </div>
      </main>
      <PastoralBottomHills />
    </div>
  );
}
