import React, { useMemo, useState } from "react";
import {
  Camera,
  CheckCircle2,
  IndianRupee,
  Map as MapIcon,
  MessageSquare,
  Phone,
  RotateCcw,
  Share2,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  ThermometerSnowflake,
  Users,
  AlertTriangle,
} from "lucide-react";
import RiskMap from "../RiskMap";
import PlotTelemetryCard from "../PlotTelemetryCard";
import OnboardingForm from "../OnboardingForm";
import WeatherSimulator from "../WeatherSimulator";
import CalibrationLog from "../CalibrationLog";
import { buildLocalDualAdvisory, getAuthToken } from "../../services/api";
import { getVerifyExternalUrl, normalizePhone10 } from "../../utils/routing";

const SIDEBAR_ITEMS = [
  { id: "map", label: "Risk Map", icon: MapIcon },
  { id: "simulator", label: "Weather Simulator", icon: Sliders },
  { id: "alerts", label: "Alerts & Feedback", icon: SlidersHorizontal },
  { id: "triage", label: "Leaf Triage", icon: Camera },
];

export default function AdminConsole({
  plots,
  clusterOffsets,
  feedbackHistory,
  triageHistory,
  selectedPlotId,
  onSelectPlot,
  activeTab,
  onChangeTab,
  onEvaluationComplete,
  onPlotCreated,
  onFeedbackRecorded,
  onAdjustClusterDelta,
  onOpenLeafTriage,
  onOpenMorningCheck,
}) {
  const [pinAdjustMode, setPinAdjustMode] = useState(false);
  const [draftCoords, setDraftCoords] = useState({ latitude: 25.3182, longitude: 85.2804 });

  const selectedPlot = plots.find((p) => p.plot_id === selectedPlotId) || plots[0];
  const selectedClusterOffset = clusterOffsets.find(
    (c) => c.cluster_id === selectedPlot?.cluster_id
  );

  // Compact Top KPIs (strictly 3 numbers)
  const frostCount = plots.filter(
    (p) => p.evaluation?.risk_level === "CRITICAL_FROST"
  ).length;

  const phoneGroups = useMemo(() => {
    const map = new Map();
    plots.forEach((p) => {
      const key = normalizePhone10(p.phone_number) || p.phone_number;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    });
    return Array.from(map.entries()).map(([phone, groupPlots]) => {
      const primary = groupPlots[0];
      const advisory = buildLocalDualAdvisory(primary, primary.evaluation || {});
      const lines = groupPlots.map((gp) => {
        const risk = gp.evaluation?.risk_level || "SAFE";
        const tag =
          risk === "CRITICAL_FROST"
            ? "CRITICAL FROST"
            : risk === "BLIGHT_WATCH"
            ? "BLIGHT WATCH"
            : "SAFE";
        return `• ${gp.farmer_name} (${gp.crop_type}, ${gp.village}): ${tag}`;
      });
      const consolidatedText = `फसलकवच / FASALKAVACH (${groupPlots.length} plot${
        groupPlots.length > 1 ? "s" : ""
      }):\n${lines.join("\n")}\n${advisory.sms.sms_hi.split("\n")[1] || ""}`;
      return {
        phone,
        e164: primary.phone_number,
        plots: groupPlots,
        consolidatedText,
        waUrl: `https://wa.me/?text=${encodeURIComponent(consolidatedText)}`,
      };
    });
  }, [plots]);

  const sharedPhonesProtected = phoneGroups.length;
  const multiPlotHouseholds = phoneGroups.filter((g) => g.plots.length > 1).length;

  const totalSavingsInr = clusterOffsets.reduce(
    (acc, c) => acc + Number(c.estimated_savings_inr || 0),
    0
  );

  const selectedPhonePlotCount =
    phoneGroups.find(
      (g) => g.phone === normalizePhone10(selectedPlot?.phone_number)
    )?.plots.length || 1;

  return (
    <div className="min-h-[calc(100vh-110px)] bg-slate-950 text-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {!getAuthToken() && (
          <div className="rounded-2xl bg-amber-950/60 border border-amber-500/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>Not signed in on this device:</strong> Weather Simulator will run in local preview and will not send real TextBee SMS until you sign in.
              </span>
            </div>
            <a
              href="/login"
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold transition shrink-0"
            >
              Sign in at /login
            </a>
          </div>
        )}
        {/* Compact Top KPI Bar (2-col mobile, 3-col desktop) */}
        <section className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5">
          <div className="col-span-2 lg:col-span-1 rounded-2xl bg-slate-900 border border-slate-800 px-4 py-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Active Frost Alerts
              </p>
              <p className="text-2xl font-extrabold text-[#E8503E] mt-0.5">
                {frostCount}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#E8503E]/15 border border-[#E8503E]/40 flex items-center justify-center text-[#E8503E]">
              <ThermometerSnowflake className="w-6 h-6" />
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-2xl bg-slate-900 border border-slate-800 px-4 py-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Shared Phones Protected
              </p>
              <p className="text-2xl font-extrabold text-[#FEC84B] mt-0.5">
                {sharedPhonesProtected}{" "}
                <span className="text-xs font-medium text-slate-400">
                  ({multiPlotHouseholds} multi-plot)
                </span>
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#FEC84B]/15 border border-[#FEC84B]/40 flex items-center justify-center text-[#FEC84B]">
              <Users className="w-6 h-6" />
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-2xl bg-slate-900 border border-slate-800 px-4 py-3.5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Estimated Crop Value Saved (₹)
              </p>
              <p className="text-2xl font-extrabold text-[#2E8B57] mt-0.5 flex items-center gap-0.5">
                <IndianRupee className="w-5 h-5" />
                {totalSavingsInr.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#0F5E2E]/50 border border-[#2E8B57]/50 flex items-center justify-center text-[#DFF2DB]">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          </div>
        </section>

        {/* Sidebar + Main Panel */}
        <div className="flex flex-col lg:flex-row gap-5 items-start">
          {/* Left Sidebar (4 items max) */}
          <aside className="w-full lg:w-60 shrink-0">
            <nav
              aria-label="Admin Console Navigation"
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-2 bg-slate-900 border border-slate-800 rounded-2xl p-2"
            >
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeTab(item.id)}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2.5 transition text-left ${
                      active
                        ? "bg-[#0F5E2E] text-white border border-[#2E8B57]/60 shadow"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Workspace */}
          <div className="flex-1 min-w-0 w-full space-y-5">
            {/* Quick Plot Selector Strip (Map / Simulator / Alerts) */}
            {activeTab !== "triage" && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {plots.map((p) => {
                  const r = p.evaluation?.risk_level || "SAFE";
                  const isSel = p.plot_id === selectedPlot?.plot_id;
                  const dotColor =
                    r === "CRITICAL_FROST"
                      ? "bg-[#DC2626]"
                      : r === "BLIGHT_WATCH"
                      ? "bg-[#D97706]"
                      : "bg-[#16A34A]";
                  return (
                    <button
                      key={p.plot_id}
                      type="button"
                      onClick={() => onSelectPlot(p.plot_id)}
                      className={`shrink-0 min-h-[48px] flex items-center gap-2 px-3.5 rounded-xl text-xs font-semibold border transition ${
                        isSel
                          ? "bg-[#0F5E2E]/50 border-[#2E8B57] text-white shadow"
                          : "bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} />
                      <span>{p.farmer_name}</span>
                      <span className="text-slate-400">
                        {p.crop_type} · {p.village}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Tab 1: Risk Map + Telemetry -> Monitor Cluster Offsets & Crop Value Saved */}
            {activeTab === "map" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                  <div className="xl:col-span-6">
                    <RiskMap
                      plots={plots}
                      selectedPlotId={selectedPlot?.plot_id}
                      onSelectPlot={onSelectPlot}
                      pinAdjustMode={pinAdjustMode}
                      draftCoords={draftCoords}
                      onUpdateDraftCoords={setDraftCoords}
                    />
                  </div>
                  <div className="xl:col-span-6">
                    <PlotTelemetryCard
                      plot={selectedPlot}
                      clusterOffset={selectedClusterOffset}
                      sharedPhoneCount={selectedPhonePlotCount}
                    />
                  </div>
                </div>

                {/* Cluster Offset & Crop Value Saved Strip */}
                <div className="rounded-2xl bg-slate-900 border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="text-slate-400">
                      Cluster:{" "}
                      <strong className="text-white">
                        {selectedPlot?.village}, {selectedPlot?.district}
                      </strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-sky-300 font-bold">
                      δ_local:{" "}
                      {(selectedClusterOffset?.delta_local ?? 0) > 0
                        ? `+${selectedClusterOffset?.delta_local}`
                        : selectedClusterOffset?.delta_local ?? 0}
                      °C
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-emerald-300 font-bold">
                      Cluster Saved: ₹
                      {Number(
                        selectedClusterOffset?.estimated_savings_inr || 0
                      ).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onChangeTab("alerts")}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition"
                  >
                    Manage Calibration &amp; Alerts →
                  </button>
                </div>

                {/* Plot Onboarding Form (PIN Code -> Block Centroid Fallback + Map Pin Adjust) */}
                <OnboardingForm
                  allPlots={plots}
                  clusterOffsets={clusterOffsets}
                  draftCoords={draftCoords}
                  pinAdjustMode={pinAdjustMode}
                  onTogglePinAdjust={setPinAdjustMode}
                  onSetDraftCoords={setDraftCoords}
                  onPlotCreated={onPlotCreated}
                />
              </div>
            )}

            {/* Tab 2: Weather Simulator */}
            {activeTab === "simulator" && (
              <WeatherSimulator
                selectedPlot={selectedPlot}
                allPlots={plots}
                clusterOffsets={clusterOffsets}
                onEvaluationComplete={onEvaluationComplete}
              />
            )}

            {/* Tab 3: Alerts & Feedback */}
            {activeTab === "alerts" && (
              <div className="space-y-5">
                {/* Consolidated Shared-Phone SMS Dispatch Preview */}
                <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-white flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-sky-400" />
                        Consolidated Shared-Phone SMS Dispatch (Amazon SNS)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Plots sharing one household number are grouped into a single SMS + Morning Check link
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {phoneGroups.map((group) => (
                      <div
                        key={group.phone}
                        className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300">
                            <Phone className="w-3.5 h-3.5" />
                            {group.e164}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 font-semibold">
                            {group.plots.length} plot{group.plots.length > 1 ? "s" : ""}
                          </span>
                        </div>
                        <pre className="text-xs whitespace-pre-wrap break-words font-devanagari text-slate-200 bg-slate-900/90 rounded-lg p-2.5 border border-slate-800 leading-relaxed overflow-x-auto">
                          {group.consolidatedText}
                        </pre>
                        <div className="flex flex-wrap gap-2">
                          <a
                            href={group.waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[#16A34A] hover:bg-green-600 text-xs font-bold text-white transition"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            WhatsApp
                          </a>
                          <a
                            href={getVerifyExternalUrl(group.phone)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition"
                          >
                            Morning Check (:5174)
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Cluster delta_local Offset Controls + Calibration Log */}
                <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
                    Village Cluster Offset Controls (δ_local)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {clusterOffsets.map((c) => (
                      <div
                        key={c.cluster_id}
                        className="rounded-xl bg-slate-950 border border-slate-800 p-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-xs font-bold text-white">
                            {c.block}, {c.district}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            δ_local:{" "}
                            <span className="text-sky-300 font-bold">
                              {c.delta_local > 0 ? `+${c.delta_local}` : c.delta_local}°C
                            </span>{" "}
                            · Reports: {c.total_reports}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustClusterDelta(c.cluster_id, -0.1)}
                            className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white"
                          >
                            -0.1
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustClusterDelta(c.cluster_id, 0.1)}
                            className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white"
                          >
                            +0.1
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustClusterDelta(c.cluster_id, null)}
                            title="Reset to 0.0°C"
                            className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <CalibrationLog
                  selectedPlot={selectedPlot}
                  clusterOffsets={clusterOffsets}
                  feedbackHistory={feedbackHistory}
                  onFeedbackRecorded={onFeedbackRecorded}
                />
              </div>
            )}

            {/* Tab 4: Leaf Triage Admin Review */}
            {activeTab === "triage" && (
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      <Camera className="w-4 h-4 text-emerald-400" />
                      Bedrock Vision Leaf Triage Review
                    </h2>
                    <p className="text-xs text-slate-400">
                      Operator audit of uploaded farmer leaf photos &amp; Late Blight vs. Frost Burn verdicts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLeafTriage}
                    className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white inline-flex items-center gap-2 shadow transition"
                  >
                    <Camera className="w-4 h-4" />
                    Analyze New Leaf Photo
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {triageHistory.map((item) => {
                    const isHealthy = item.diagnosis === "HEALTHY";
                    const isFrost = item.diagnosis === "FROST_BURN";
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isHealthy ? (
                              <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
                            ) : (
                              <AlertTriangle
                                className={`w-5 h-5 shrink-0 ${
                                  isFrost ? "text-[#DC2626]" : "text-[#D97706]"
                                }`}
                              />
                            )}
                            <div>
                              <p className="text-sm font-bold text-white font-devanagari">
                                {item.diagnosis_label_hi}
                              </p>
                              <p className="text-xs text-slate-400">
                                {item.crop_type} · {item.diagnosis_label_en} ({item.confidence_pct}%)
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold text-white ${
                              isHealthy
                                ? "bg-[#16A34A]"
                                : isFrost
                                ? "bg-[#DC2626]"
                                : "bg-[#D97706]"
                            }`}
                          >
                            {item.diagnosis}
                          </span>
                        </div>

                        {item.previewUrl && (
                          <img
                            src={item.previewUrl}
                            alt={`${item.crop_type} leaf`}
                            className="max-h-36 rounded-lg object-cover border border-slate-800"
                          />
                        )}

                        <ul className="space-y-1 text-xs text-slate-200 font-devanagari">
                          {(item.verdict_lines_hi || []).slice(0, 2).map((line, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
