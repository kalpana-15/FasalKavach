import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Snowflake,
  IndianRupee,
  SlidersHorizontal,
  History,
  ShieldCheck,
} from "lucide-react";
import { submitGroundTruthFeedback } from "../services/api";

export default function CalibrationLog({
  selectedPlot,
  clusterOffsets,
  feedbackHistory,
  onFeedbackRecorded,
}) {
  const [irrigationDone, setIrrigationDone] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [feedOpen, setFeedOpen] = useState(false);

  const totalSavingsInr = clusterOffsets.reduce(
    (acc, c) => acc + Number(c.estimated_savings_inr || 0),
    0
  );

  const activeCluster = clusterOffsets.find(
    (c) => c.cluster_id === selectedPlot?.cluster_id
  ) || {
    cluster_id: selectedPlot?.cluster_id,
    delta_local: 0,
    consecutive_false_positives: 0,
    estimated_savings_inr: 0,
  };

  const handleLogOutcome = async (outcome) => {
    if (!selectedPlot) return;
    setSubmitting(true);
    const previousAlert = selectedPlot.evaluation?.risk_level || "CRITICAL_FROST";
    const res = await submitGroundTruthFeedback({
      plot: selectedPlot,
      outcome,
      irrigationDone,
      previousAlert,
      clusterOffset: activeCluster,
    });
    onFeedbackRecorded(res);

    const fb = res.feedback;
    if (fb.fatigue_adjusted) {
      setStatusMsg(
        `False-positive fatigue shield triggered! Tightened ${activeCluster.cluster_id} δ_local from ${fb.delta_local_before}°C to ${fb.delta_local_after}°C.`
      );
    } else if (fb.savings_added_inr > 0) {
      setStatusMsg(
        `Verified evening irrigation save! Added ₹${fb.savings_added_inr.toLocaleString("en-IN")} to cluster crop loss prevented.`
      );
    } else {
      setStatusMsg(
        `Logged ${outcome} for ${selectedPlot.village}. Updated cluster δ_local to ${fb.delta_local_after}°C.`
      );
    }
    setSubmitting(false);
  };

  return (
    <div className="bg-[#101318] border border-[#1E242B] rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header + Savings Counter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#34D399]" />
            Morning Ground-Truth Calibration Log
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            Feedback calibrates village cluster δ_local &amp; prevents false-positive alert fatigue
          </p>
        </div>

        <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/25 px-3.5 py-2 text-right">
          <div className="text-[10px] uppercase tracking-wider text-[#6EE7B7] font-semibold">
            Estimated Crop Loss Prevented
          </div>
          <div className="text-xl font-bold text-[#F4F4F5] flex items-center justify-end gap-0.5 tabular-nums">
            <IndianRupee className="w-4 h-4 text-[#34D399]" />
            {totalSavingsInr.toLocaleString("en-IN")}
          </div>
        </div>
      </div>

      {/* Selected Cluster Calibration Status */}
      <div className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <span className="text-[#9CA3AF]">Active Cluster: </span>
          <span className="font-semibold text-[#F4F4F5]">
            {selectedPlot?.village}, {selectedPlot?.district}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="px-2.5 py-1 rounded-lg bg-[#101318] text-[#7DD3FC] font-semibold tabular-nums">
            δ_local: {activeCluster.delta_local > 0 ? `+${activeCluster.delta_local}` : activeCluster.delta_local}°C
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#101318] text-[#D4D4D8]">
            False-Positive Streak: {activeCluster.consecutive_false_positives || 0}/2
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="space-y-2.5">
        <label className="inline-flex items-center gap-2 text-xs text-[#E4E4E7] cursor-pointer">
          <input
            type="checkbox"
            checked={irrigationDone}
            onChange={(e) => setIrrigationDone(e.target.checked)}
            className="rounded bg-[#0B0D11] border-[#262E37] accent-[#10B981]"
          />
          <span>Farmer confirmed light evening irrigation before 7:00 PM</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={submitting || !selectedPlot}
            onClick={() => handleLogOutcome("FROST_SEEN")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#F87171]/15 hover:bg-[#F87171]/25 border border-[#F87171]/35 text-xs font-bold text-[#FCA5A5] transition disabled:opacity-60"
          >
            <Snowflake className="w-4 h-4" />
            Frost Seen on Leaves (पाला दिखा)
          </button>

          <button
            type="button"
            disabled={submitting || !selectedPlot}
            onClick={() => handleLogOutcome("CROP_SAFE")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-xs font-bold text-[#052E16] transition disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            Crop Safe (फसल सुरक्षित)
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-[#38BDF8]/12 border border-[#38BDF8]/30 px-3 py-2 flex items-center gap-2 text-xs text-[#7DD3FC]">
          <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Collapsible Verification Feed */}
      <div className="border-t border-[#1E242B] pt-3">
        <button
          type="button"
          onClick={() => setFeedOpen((v) => !v)}
          aria-expanded={feedOpen}
          className="w-full min-h-[40px] flex items-center justify-between gap-2 text-xs font-semibold text-[#D4D4D8] hover:text-[#F4F4F5] transition"
        >
          <span className="inline-flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-[#9CA3AF]" />
            Verification History
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-md bg-[#171B22] text-[#D4D4D8] text-[11px]">
              {feedbackHistory.length}
            </span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                feedOpen ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>

        {feedOpen && (
          <div className="space-y-2 max-h-52 overflow-y-auto no-scrollbar pt-2.5 fk-fade-up">
            {feedbackHistory.map((item) => (
              <div
                key={item.feedback_id}
                className="rounded-xl bg-[#0B0D11] border border-[#1E242B] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#F4F4F5]">{item.farmer_name}</span>{" "}
                  <span className="text-[#9CA3AF]">({item.village})</span>
                  <div className="text-[11px] text-[#9CA3AF]">
                    δ_local: {item.delta_local_before}°C →{" "}
                    <span className="text-[#7DD3FC] font-semibold">{item.delta_local_after}°C</span>
                    {item.irrigation_done ? " · Irrigated" : ""}
                    {item.fatigue_adjusted ? " · Fatigue Shield" : ""}
                  </div>
                </div>

                <div className="text-right">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      item.outcome === "FROST_SEEN"
                        ? "bg-[#F87171]/15 text-[#FCA5A5]"
                        : "bg-[#34D399]/15 text-[#6EE7B7]"
                    }`}
                  >
                    {item.outcome === "FROST_SEEN" ? "FROST SEEN" : "CROP SAFE"}
                  </span>
                  {item.savings_added_inr > 0 && (
                    <div className="text-[11px] font-bold text-[#34D399] mt-0.5">
                      +₹{item.savings_added_inr.toLocaleString("en-IN")} saved
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
