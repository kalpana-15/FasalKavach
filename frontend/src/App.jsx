import React, { useEffect, useState } from "react";
import {
  Shield,
  Camera,
  ThermometerSnowflake,
  CloudFog,
  CheckCircle2,
  Clock,
  Server,
} from "lucide-react";
import {
  INITIAL_CLUSTER_OFFSETS,
  INITIAL_FEEDBACK_HISTORY,
  INITIAL_MOCK_PLOTS,
} from "./data/mockPlots";
import RiskMap from "./components/RiskMap";
import PlotTelemetryCard from "./components/PlotTelemetryCard";
import OnboardingForm from "./components/OnboardingForm";
import WeatherSimulator from "./components/WeatherSimulator";
import CalibrationLog from "./components/CalibrationLog";
import LeafTriageModal from "./components/LeafTriageModal";

export default function App() {
  const [plots, setPlots] = useState(INITIAL_MOCK_PLOTS);
  const [clusterOffsets, setClusterOffsets] = useState(INITIAL_CLUSTER_OFFSETS);
  const [feedbackHistory, setFeedbackHistory] = useState(INITIAL_FEEDBACK_HISTORY);
  const [selectedPlotId, setSelectedPlotId] = useState(INITIAL_MOCK_PLOTS[0].plot_id);
  const [pinAdjustMode, setPinAdjustMode] = useState(false);
  const [draftCoords, setDraftCoords] = useState({ latitude: 25.3182, longitude: 85.2804 });
  const [leafModalOpen, setLeafModalOpen] = useState(false);
  const [backendConnected, setBackendConnected] = useState(false);

  // Optionally sync with local Python server if running at VITE_API_BASE_URL
  useEffect(() => {
    const apiBase = import.meta.env.VITE_API_BASE_URL;
    if (!apiBase) return;
    fetch(`${apiBase}/api/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.status === "ok") setBackendConnected(true);
      })
      .catch(() => setBackendConnected(false));
  }, []);

  const selectedPlot = plots.find((p) => p.plot_id === selectedPlotId) || plots[0];
  const selectedClusterOffset = clusterOffsets.find(
    (c) => c.cluster_id === selectedPlot?.cluster_id
  );
  const sharedPhoneCount = plots.filter(
    (p) => p.phone_number === selectedPlot?.phone_number
  ).length;

  const frostCount = plots.filter(
    (p) => p.evaluation?.risk_level === "CRITICAL_FROST"
  ).length;
  const blightCount = plots.filter(
    (p) => p.evaluation?.risk_level === "BLIGHT_WATCH"
  ).length;
  const safeCount = plots.filter((p) => p.evaluation?.risk_level === "SAFE").length;

  const handleEvaluationComplete = (plotId, evaluation, dialect) => {
    setPlots((prev) =>
      prev.map((p) =>
        p.plot_id === plotId ? { ...p, dialect: dialect || p.dialect, evaluation } : p
      )
    );
  };

  const handlePlotCreated = (newPlot) => {
    setPlots((prev) => [newPlot, ...prev]);
    setClusterOffsets((prev) => {
      if (prev.some((c) => c.cluster_id === newPlot.cluster_id)) return prev;
      return [
        ...prev,
        {
          cluster_id: newPlot.cluster_id,
          district: newPlot.district,
          block: newPlot.village,
          delta_local: 0.0,
          consecutive_false_positives: 0,
          total_reports: 0,
          frost_confirmed_count: 0,
          estimated_savings_inr: 0,
          updated_at: new Date().toISOString(),
        },
      ];
    });
    setSelectedPlotId(newPlot.plot_id);
  };

  const handleFeedbackRecorded = ({ feedback, cluster_offset }) => {
    setFeedbackHistory((prev) => [feedback, ...prev]);
    setClusterOffsets((prev) =>
      prev.map((c) => (c.cluster_id === cluster_offset.cluster_id ? cluster_offset : c))
    );
    // Reflect updated delta_local on plots in that cluster
    setPlots((prev) =>
      prev.map((p) =>
        p.cluster_id === cluster_offset.cluster_id && p.evaluation
          ? {
              ...p,
              evaluation: {
                ...p.evaluation,
                delta_local: cluster_offset.delta_local,
                adjusted_t_min: Number(
                  ((p.evaluation.raw_t_min ?? 4) + cluster_offset.delta_local).toFixed(2)
                ),
              },
            }
          : p
      )
    );
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-950/50">
              <Shield className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                  FasalKavach
                </h1>
                <span className="text-base font-bold text-emerald-400 font-devanagari">
                  फसलकवच
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Pre-Sunset Microclimate Frost (Pala) &amp; Late Blight Early-Warning · North India
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Risk Counts */}
            <div className="hidden md:flex items-center gap-1.5 mr-1">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-950/70 border border-red-700/60 text-xs font-bold text-red-300">
                <ThermometerSnowflake className="w-3.5 h-3.5" />
                {frostCount} Frost
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-950/70 border border-amber-700/60 text-xs font-bold text-amber-300">
                <CloudFog className="w-3.5 h-3.5" />
                {blightCount} Blight
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-700/60 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {safeCount} Safe
              </span>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] text-slate-300">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              4:00 PM IST Trigger
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] text-slate-300">
              <Server className="w-3.5 h-3.5 text-sky-400" />
              {backendConnected ? "Local Lambda API" : "MOCK_AWS=true (ap-south-1)"}
            </span>

            <button
              type="button"
              onClick={() => setLeafModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shadow transition"
            >
              <Camera className="w-4 h-4" />
              Leaf Blight Photo Triage
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-6">
        {/* Quick Plot Selector Strip */}
        <section className="flex items-center gap-2 overflow-x-auto pb-1">
          {plots.map((p) => {
            const r = p.evaluation?.risk_level || "SAFE";
            const isSel = p.plot_id === selectedPlotId;
            const dotColor =
              r === "CRITICAL_FROST"
                ? "bg-red-500"
                : r === "BLIGHT_WATCH"
                ? "bg-amber-500"
                : "bg-green-500";
            return (
              <button
                key={p.plot_id}
                type="button"
                onClick={() => setSelectedPlotId(p.plot_id)}
                className={`shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                  isSel
                    ? "bg-slate-800 border-emerald-500 text-white shadow"
                    : "bg-slate-900/70 border-slate-800 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                <span className="font-semibold">{p.farmer_name}</span>
                <span className="text-slate-400">
                  {p.crop_type} · {p.village}
                </span>
              </button>
            );
          })}
        </section>

        {/* Module 1: Map + Plot Telemetry Card */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6">
            <RiskMap
              plots={plots}
              selectedPlotId={selectedPlotId}
              onSelectPlot={setSelectedPlotId}
              pinAdjustMode={pinAdjustMode}
              draftCoords={draftCoords}
              onUpdateDraftCoords={setDraftCoords}
            />
          </div>
          <div className="lg:col-span-6">
            <PlotTelemetryCard
              plot={selectedPlot}
              clusterOffset={selectedClusterOffset}
              sharedPhoneCount={sharedPhoneCount}
            />
          </div>
        </section>

        {/* Module 3 (Demo Centerpiece): Live Weather Simulator */}
        <section>
          <WeatherSimulator
            selectedPlot={selectedPlot}
            allPlots={plots}
            clusterOffsets={clusterOffsets}
            onEvaluationComplete={handleEvaluationComplete}
          />
        </section>

        {/* Module 2 & Module 4: Onboarding + Calibration Log */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6">
            <OnboardingForm
              allPlots={plots}
              clusterOffsets={clusterOffsets}
              draftCoords={draftCoords}
              pinAdjustMode={pinAdjustMode}
              onTogglePinAdjust={setPinAdjustMode}
              onSetDraftCoords={setDraftCoords}
              onPlotCreated={handlePlotCreated}
            />
          </div>
          <div className="lg:col-span-6">
            <CalibrationLog
              selectedPlot={selectedPlot}
              clusterOffsets={clusterOffsets}
              feedbackHistory={feedbackHistory}
              onFeedbackRecorded={handleFeedbackRecorded}
            />
          </div>
        </section>
      </main>

      <LeafTriageModal
        isOpen={leafModalOpen}
        onClose={() => setLeafModalOpen(false)}
        defaultCrop={selectedPlot?.crop_type === "Tomato" ? "Tomato" : "Potato"}
      />
    </div>
  );
}
