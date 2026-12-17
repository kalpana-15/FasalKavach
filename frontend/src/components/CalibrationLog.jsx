import React, { useState } from "react";
import {
  CheckCircle2,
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
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
      {/* Header + Savings Counter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
            Morning Ground-Truth Calibration Log
          </h2>
          <p className="text-xs text-slate-400">
            Feedback calibrates village cluster δ_local &amp; prevents false-positive alert fatigue
          </p>
        </div>

        <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/40 px-3.5 py-2 text-right">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-semibold">
            Estimated Crop Loss Prevented
          </div>
          <div className="text-xl font-extrabold text-white flex items-center justify-end gap-0.5">
            <IndianRupee className="w-4 h-4 text-emerald-400" />
            {totalSavingsInr.toLocaleString("en-IN")}
          </div>
        </div>
      </div>

      {/* Selected Cluster Calibration Status */}
      <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <span className="text-slate-400">Active Cluster: </span>
          <span className="font-semibold text-white">
            {selectedPlot?.village}, {selectedPlot?.district}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-sky-300 font-semibold">
            δ_local: {activeCluster.delta_local > 0 ? `+${activeCluster.delta_local}` : activeCluster.delta_local}°C
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300">
            False-Positive Streak: {activeCluster.consecutive_false_positives || 0}/2
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="space-y-2.5">
        <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={irrigationDone}
            onChange={(e) => setIrrigationDone(e.target.checked)}
            className="rounded bg-slate-950 border-slate-600 text-emerald-500"
          />
          <span>Farmer confirmed light evening irrigation before 7:00 PM (Reply 1=Done)</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={submitting || !selectedPlot}
            onClick={() => handleLogOutcome("FROST_SEEN")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-red-600/90 hover:bg-red-500 text-xs font-bold text-white transition shadow disabled:opacity-60"
          >
            <Snowflake className="w-4 h-4" />
            Frost Seen on Leaves (पाला दिखा)
          </button>

          <button
            type="button"
            disabled={submitting || !selectedPlot}
            onClick={() => handleLogOutcome("CROP_SAFE")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 text-xs font-bold text-white transition shadow disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            Crop Safe (फसल सुरक्षित)
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl bg-sky-950/60 border border-sky-600/40 px-3 py-2 flex items-center gap-2 text-xs text-sky-200">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Live Feedback Feed */}
      <div>
        <div className="text-xs font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-slate-400" />
          Recent Verification Feed
        </div>
        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
          {feedbackHistory.map((item) => (
            <div
              key={item.feedback_id}
              className="rounded-xl bg-slate-950/70 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div>
                <span className="font-semibold text-white">{item.farmer_name}</span>{" "}
                <span className="text-slate-400">({item.village})</span>
                <div className="text-[11px] text-slate-400">
                  δ_local: {item.delta_local_before}°C →{" "}
                  <span className="text-sky-300 font-semibold">{item.delta_local_after}°C</span>
                  {item.irrigation_done ? " · Irrigated" : ""}
                  {item.fatigue_adjusted ? " · Fatigue Shield" : ""}
                </div>
              </div>

              <div className="text-right">
                <span
                  className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    item.outcome === "FROST_SEEN"
                      ? "bg-red-950 text-red-300 border border-red-700"
                      : "bg-emerald-950 text-emerald-300 border border-emerald-700"
                  }`}
                >
                  {item.outcome === "FROST_SEEN" ? "FROST SEEN" : "CROP SAFE"}
                </span>
                {item.savings_added_inr > 0 && (
                  <div className="text-[11px] font-bold text-emerald-400 mt-0.5">
                    +₹{item.savings_added_inr.toLocaleString("en-IN")} saved
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
