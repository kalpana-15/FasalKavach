import React, { useMemo, useState } from "react";
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  IndianRupee,
  Map as MapIcon,
  MessageSquare,
  Phone,
  PlusCircle,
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
import { buildLocalDualAdvisory } from "../../services/api";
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
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [offsetsOpen, setOffsetsOpen] = useState(false);
  const [riskFilter, setRiskFilter] = useState("ALL");
  const [copiedPhone, setCopiedPhone] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [draftCoords, setDraftCoords] = useState({ latitude: 25.3182, longitude: 85.2804 });

  const showToast = (msg) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? "" : curr));
    }, 2600);
  };

  const handleCopySms = async (phone, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPhone(phone);
      showToast("SMS copied to clipboard");
      window.setTimeout(() => {
        setCopiedPhone((curr) => (curr === phone ? "" : curr));
      }, 2000);
    } catch {
      showToast("Copy unavailable in this browser");
    }
  };

  const frostCount = plots.filter((p) => p.evaluation?.risk_level === "CRITICAL_FROST").length;
  const blightCount = plots.filter((p) => p.evaluation?.risk_level === "BLIGHT_WATCH").length;
  const safeCount = plots.filter((p) => (p.evaluation?.risk_level || "SAFE") === "SAFE").length;

  const filteredPlotStrip = useMemo(() => {
    if (riskFilter === "ALL") return plots;
    return plots.filter((p) => (p.evaluation?.risk_level || "SAFE") === riskFilter);
  }, [plots, riskFilter]);

  const selectedPlot =
    filteredPlotStrip.find((p) => p.plot_id === selectedPlotId) ||
    plots.find((p) => p.plot_id === selectedPlotId) ||
    plots[0];
  const selectedClusterOffset = clusterOffsets.find(
    (c) => c.cluster_id === selectedPlot?.cluster_id
  );

  const handleDeltaUpdate = (clusterId, deltaStep, label) => {
    onAdjustClusterDelta(clusterId, deltaStep);
    showToast(
      deltaStep === null
        ? `Reset ${label} offset to 0.0°C`
        : `Updated ${label} offset (${deltaStep > 0 ? `+${deltaStep}` : deltaStep}°C)`
    );
  };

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
    <div className="min-h-[calc(100vh-64px)] bg-[#08090B] text-[#F4F4F5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Interactive Top KPI Shortcuts (hover lift + 1-tap triage navigation) */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() => {
              onChangeTab("map");
              setRiskFilter("CRITICAL_FROST");
              showToast(`Filtered to ${frostCount} critical frost alert(s)`);
            }}
            className="text-left rounded-2xl bg-[#101318] border border-[#1E242B] hover:border-[#F87171]/40 hover:-translate-y-0.5 px-4 py-3.5 flex items-center justify-between fk-press"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Active Frost Alerts
              </p>
              <p className="text-2xl font-bold text-[#F87171] mt-0.5 tabular-nums">
                {frostCount}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#F87171]/12 flex items-center justify-center text-[#F87171]">
              <ThermometerSnowflake className="w-5 h-5" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab("alerts")}
            className="text-left rounded-2xl bg-[#101318] border border-[#1E242B] hover:border-[#FBBF24]/40 hover:-translate-y-0.5 px-4 py-3.5 flex items-center justify-between fk-press"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Shared Phones Protected
              </p>
              <p className="text-2xl font-bold text-[#FBBF24] mt-0.5 tabular-nums">
                {sharedPhonesProtected}{" "}
                <span className="text-xs font-medium text-[#9CA3AF]">
                  ({multiPlotHouseholds} multi-plot)
                </span>
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#FBBF24]/12 flex items-center justify-center text-[#FBBF24]">
              <Users className="w-5 h-5" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onChangeTab("alerts");
              setOffsetsOpen(true);
            }}
            className="text-left rounded-2xl bg-[#101318] border border-[#1E242B] hover:border-[#34D399]/40 hover:-translate-y-0.5 px-4 py-3.5 flex items-center justify-between fk-press"
          >
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Est. Crop Value Saved
              </p>
              <p className="text-2xl font-bold text-[#34D399] mt-0.5 flex items-center gap-0.5 tabular-nums">
                <IndianRupee className="w-5 h-5" />
                {totalSavingsInr.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#34D399]/12 flex items-center justify-center text-[#34D399]">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </button>
        </section>

        {/* Sidebar + Main Panel */}
        <div className="flex flex-col lg:flex-row gap-5 items-start">
          {/* Left Sidebar (4 items max) */}
          <aside className="w-full lg:w-56 shrink-0">
            <nav
              aria-label="Admin Console Navigation"
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1.5 bg-[#101318] border border-[#1E242B] rounded-2xl p-2"
            >
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeTab(item.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2.5 fk-press text-left ${
                      active
                        ? "bg-[#10B981]/10 text-[#34D399] border border-[#10B981]/25"
                        : "text-[#D4D4D8] hover:bg-[#171B22] hover:text-[#F4F4F5] border border-transparent"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate flex-1">{item.label}</span>
                    {item.id === "map" && frostCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[#F87171]/15 text-[#FCA5A5] text-[10px] font-bold tabular-nums">
                        {frostCount}
                      </span>
                    )}
                    {item.id === "triage" && triageHistory.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[#171B22] text-[#D4D4D8] text-[10px] font-bold tabular-nums">
                        {triageHistory.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Workspace */}
          <div className="flex-1 min-w-0 w-full space-y-6">
            {/* Triage Filter Pills + Single-Row Plot Selector (Hick's Law: reduce scanning load) */}
            {activeTab !== "triage" && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1.5 bg-[#101318] border border-[#1E242B] rounded-2xl p-1.5">
                    {[
                      {
                        id: "ALL",
                        label: "All",
                        count: plots.length,
                        dot: null,
                        activeCls: "bg-[#171B22] text-[#F4F4F5] border-[#262E37]",
                      },
                      {
                        id: "CRITICAL_FROST",
                        label: "Critical",
                        count: frostCount,
                        dot: "bg-[#F87171]",
                        activeCls: "bg-[#F87171]/12 text-[#FCA5A5] border-[#F87171]/40",
                      },
                      {
                        id: "BLIGHT_WATCH",
                        label: "Blight",
                        count: blightCount,
                        dot: "bg-[#FBBF24]",
                        activeCls: "bg-[#FBBF24]/12 text-[#FDE68A] border-[#FBBF24]/40",
                      },
                      {
                        id: "SAFE",
                        label: "Safe",
                        count: safeCount,
                        dot: "bg-[#34D399]",
                        activeCls: "bg-[#10B981]/12 text-[#6EE7B7] border-[#10B981]/40",
                      },
                    ].map((f) => {
                      const active = riskFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            setRiskFilter(f.id);
                            if (f.id !== "ALL") {
                              const currentMatch =
                                (selectedPlot?.evaluation?.risk_level || "SAFE") === f.id;
                              if (!currentMatch) {
                                const firstMatch = plots.find(
                                  (p) => (p.evaluation?.risk_level || "SAFE") === f.id
                                );
                                if (firstMatch) onSelectPlot(firstMatch.plot_id);
                              }
                            }
                          }}
                          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold fk-press inline-flex items-center gap-2 border ${
                            active
                              ? `${f.activeCls} shadow-sm`
                              : "text-[#9CA3AF] hover:text-[#E4E4E7] hover:bg-[#171B22]/50 border-transparent"
                          }`}
                        >
                          {f.dot && <span className={`w-2 h-2 rounded-full ${f.dot} shrink-0`} />}
                          <span>{f.label}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-xs font-bold tabular-nums ${
                              active ? "bg-[#0B0D11] text-[#E4E4E7]" : "text-[#71717A]"
                            }`}
                          >
                            {f.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-[#71717A] hidden sm:inline">
                    Select a plot to inspect or simulate
                  </span>
                </div>

                {filteredPlotStrip.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF] py-1">No plots match this risk level.</p>
                ) : (
                  <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-0.5">
                    {filteredPlotStrip.map((p) => {
                      const r = p.evaluation?.risk_level || "SAFE";
                      const isSel = p.plot_id === selectedPlot?.plot_id;
                      const dotColor =
                        r === "CRITICAL_FROST"
                          ? "bg-[#F87171]"
                          : r === "BLIGHT_WATCH"
                          ? "bg-[#FBBF24]"
                          : "bg-[#34D399]";
                      const selectedCls =
                        r === "CRITICAL_FROST"
                          ? "bg-[#F87171]/12 border-[#F87171]/45 text-[#F4F4F5]"
                          : r === "BLIGHT_WATCH"
                          ? "bg-[#FBBF24]/12 border-[#FBBF24]/45 text-[#F4F4F5]"
                          : "bg-[#10B981]/12 border-[#10B981]/40 text-[#F4F4F5]";
                      return (
                        <button
                          key={p.plot_id}
                          type="button"
                          title={`${p.farmer_name} · ${p.crop_type} · ${p.village}`}
                          onClick={() => onSelectPlot(p.plot_id)}
                          className={`shrink-0 min-h-[40px] flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium border fk-press ${
                            isSel
                              ? selectedCls
                              : "bg-[#101318] border-[#1E242B] text-[#D4D4D8] hover:bg-[#171B22] hover:text-[#E4E4E7]"
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                          <span>{p.farmer_name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 1: Risk Map + Telemetry */}
            {activeTab === "map" && (
              <div key="tab-map" className="space-y-4 fk-fade-up">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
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
                  <div key={selectedPlot?.plot_id} className="xl:col-span-6 fk-fade-up">
                    <PlotTelemetryCard
                      plot={selectedPlot}
                      clusterOffset={selectedClusterOffset}
                      sharedPhoneCount={selectedPhonePlotCount}
                    />
                  </div>
                </div>

                {/* Compact Cluster Strip */}
                <div className="rounded-2xl bg-[#101318] border border-[#1E242B] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-[#9CA3AF]">
                      Cluster:{" "}
                      <strong className="text-[#F4F4F5]">
                        {selectedPlot?.village}, {selectedPlot?.district}
                      </strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#0B0D11] text-[#7DD3FC] font-semibold tabular-nums">
                      δ_local{" "}
                      {(selectedClusterOffset?.delta_local ?? 0) > 0
                        ? `+${selectedClusterOffset?.delta_local}`
                        : selectedClusterOffset?.delta_local ?? 0}
                      °C
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#0B0D11] text-[#34D399] font-semibold tabular-nums">
                      Saved ₹
                      {Number(
                        selectedClusterOffset?.estimated_savings_inr || 0
                      ).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeTab("simulator")}
                      className="min-h-[36px] px-3 rounded-lg bg-[#10B981]/12 hover:bg-[#10B981]/20 border border-[#10B981]/30 text-xs font-semibold text-[#34D399] fk-press"
                    >
                      Simulate
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTab("alerts")}
                      className="min-h-[36px] px-3 rounded-lg bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-xs font-semibold text-[#E4E4E7] fk-press"
                    >
                      Calibration &amp; Alerts →
                    </button>
                  </div>
                </div>

                {/* Collapsible Plot Onboarding Dropdown */}
                <section className="rounded-2xl bg-[#101318] border border-[#1E242B] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOnboardingOpen((v) => !v)}
                    aria-expanded={onboardingOpen}
                    className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#171B22]/70 transition"
                  >
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#F4F4F5]">
                      <PlusCircle className="w-4 h-4 text-[#34D399]" />
                      Register New Farm Plot
                    </span>
                    <span className="inline-flex items-center gap-2 text-xs text-[#9CA3AF]">
                      <span className="hidden sm:inline">PIN lookup &amp; baseline risk</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          onboardingOpen ? "rotate-180" : ""
                        }`}
                      />
                    </span>
                  </button>

                  {onboardingOpen && (
                    <div className="p-4 pt-1 border-t border-[#1E242B] fk-fade-up">
                      <OnboardingForm
                        allPlots={plots}
                        clusterOffsets={clusterOffsets}
                        draftCoords={draftCoords}
                        pinAdjustMode={pinAdjustMode}
                        onTogglePinAdjust={setPinAdjustMode}
                        onSetDraftCoords={setDraftCoords}
                        onPlotCreated={(plot) => {
                          onPlotCreated(plot);
                          setOnboardingOpen(false);
                          showToast(`Registered ${plot.farmer_name} (${plot.crop_type})`);
                        }}
                        embedded
                      />
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* Tab 2: Weather Simulator */}
            {activeTab === "simulator" && (
              <div key="tab-simulator" className="fk-fade-up">
                <WeatherSimulator
                  selectedPlot={selectedPlot}
                  allPlots={plots}
                  clusterOffsets={clusterOffsets}
                  onEvaluationComplete={onEvaluationComplete}
                />
              </div>
            )}

            {/* Tab 3: Alerts & Feedback */}
            {activeTab === "alerts" && (
              <div key="tab-alerts" className="space-y-4 fk-fade-up">
                {/* Consolidated Shared-Phone SMS Dispatch Preview */}
                <section className="bg-[#101318] border border-[#1E242B] rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#34D399]" />
                        Consolidated Shared-Phone SMS Dispatch
                      </h2>
                      <p className="text-xs text-[#9CA3AF]">
                        Plots sharing one household number are grouped into a single SMS + Morning Check link
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {phoneGroups.map((group) => (
                      <div
                        key={group.phone}
                        className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7DD3FC]">
                            <Phone className="w-3.5 h-3.5" />
                            {group.e164}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-[#171B22] text-[#D4D4D8] font-medium">
                            {group.plots.length} plot{group.plots.length > 1 ? "s" : ""}
                          </span>
                        </div>
                        <pre className="text-xs whitespace-pre-wrap break-words font-devanagari text-[#E4E4E7] bg-[#101318] rounded-lg p-2.5 leading-relaxed overflow-x-auto">
                          {group.consolidatedText}
                        </pre>
                        <div className="flex flex-wrap gap-2">
                          <a
                            href={group.waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[#10B981] hover:bg-[#059669] text-xs font-semibold text-[#052E16] fk-press"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            WhatsApp
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopySms(group.phone, group.consolidatedText)}
                            className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border text-xs font-semibold fk-press ${
                              copiedPhone === group.phone
                                ? "bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]"
                                : "bg-[#171B22] hover:bg-[#1F242D] border-[#262E37] text-[#E4E4E7]"
                            }`}
                          >
                            {copiedPhone === group.phone ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy SMS
                              </>
                            )}
                          </button>
                          <a
                            href={getVerifyExternalUrl(group.phone)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-xs font-semibold text-[#E4E4E7] fk-press"
                          >
                            Morning Check (:5174)
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Collapsible Village Cluster Offset Controls (Progressive Disclosure) */}
                <section className="bg-[#101318] border border-[#1E242B] rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOffsetsOpen((v) => !v)}
                    aria-expanded={offsetsOpen}
                    className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#171B22]/70 transition"
                  >
                    <span className="text-sm font-semibold text-[#F4F4F5] flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-[#34D399]" />
                      Village Cluster Offsets (δ_local)
                    </span>
                    <span className="inline-flex items-center gap-2 text-xs text-[#9CA3AF]">
                      <span>{clusterOffsets.length} clusters</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          offsetsOpen ? "rotate-180" : ""
                        }`}
                      />
                    </span>
                  </button>

                  {offsetsOpen && (
                    <div className="p-4 pt-1 border-t border-[#1E242B] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 fk-fade-up">
                      {clusterOffsets.map((c) => {
                        const label = `${c.block}, ${c.district}`;
                        const atMin = Number(c.delta_local) <= -1.0;
                        const atMax = Number(c.delta_local) >= 1.0;
                        return (
                          <div
                            key={c.cluster_id}
                            className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-3 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-xs font-semibold text-[#F4F4F5]">{label}</div>
                              <div className="text-[11px] text-[#9CA3AF]">
                                δ_local:{" "}
                                <span className="text-[#7DD3FC] font-semibold tabular-nums">
                                  {c.delta_local > 0 ? `+${c.delta_local}` : c.delta_local}°C
                                </span>{" "}
                                · {c.total_reports} reports
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={atMin}
                                onClick={() => handleDeltaUpdate(c.cluster_id, -0.1, label)}
                                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-xs font-semibold text-[#E4E4E7] disabled:opacity-40"
                              >
                                -0.1
                              </button>
                              <button
                                type="button"
                                disabled={atMax}
                                onClick={() => handleDeltaUpdate(c.cluster_id, 0.1, label)}
                                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-xs font-semibold text-[#E4E4E7] disabled:opacity-40"
                              >
                                +0.1
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeltaUpdate(c.cluster_id, null, label)}
                                title="Reset to 0.0°C"
                                className="min-w-[34px] min-h-[34px] rounded-lg bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-[#D4D4D8] flex items-center justify-center"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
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
              <section className="bg-[#101318] border border-[#1E242B] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
                      <Camera className="w-4 h-4 text-[#34D399]" />
                      Leaf Triage Review
                    </h2>
                    <p className="text-xs text-[#9CA3AF]">
                      Audit uploaded farmer leaf photos &amp; Late Blight vs. Frost Burn verdicts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLeafTriage}
                    className="min-h-[42px] px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-xs font-bold text-[#052E16] inline-flex items-center gap-2 transition"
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
                        className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isHealthy ? (
                              <CheckCircle2 className="w-5 h-5 text-[#34D399] shrink-0" />
                            ) : (
                              <AlertTriangle
                                className={`w-5 h-5 shrink-0 ${
                                  isFrost ? "text-[#F87171]" : "text-[#FBBF24]"
                                }`}
                              />
                            )}
                            <div>
                              <p className="text-sm font-semibold text-[#F4F4F5] font-devanagari">
                                {item.diagnosis_label_hi}
                              </p>
                              <p className="text-xs text-[#9CA3AF]">
                                {item.crop_type} · {item.diagnosis_label_en} ({item.confidence_pct}%)
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              isHealthy
                                ? "bg-[#34D399]/15 text-[#6EE7B7]"
                                : isFrost
                                ? "bg-[#F87171]/15 text-[#FCA5A5]"
                                : "bg-[#FBBF24]/15 text-[#FDE68A]"
                            }`}
                          >
                            {item.diagnosis}
                          </span>
                        </div>

                        {item.previewUrl && (
                          <img
                            src={item.previewUrl}
                            alt={`${item.crop_type} leaf`}
                            className="max-h-36 rounded-lg object-cover border border-[#1E242B]"
                          />
                        )}

                        <ul className="space-y-1 text-xs text-[#E4E4E7] font-devanagari">
                          {(item.verdict_lines_hi || []).slice(0, 2).map((line, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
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

      {/* Floating Workflow Confirmation Toast */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 fk-pop rounded-xl bg-[#101318] border border-[#34D399]/35 shadow-[0_12px_32px_rgba(0,0,0,0.55)] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#F4F4F5]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
