import React, { useMemo, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudFog,
  FileText,
  IndianRupee,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Square,
  ThermometerSnowflake,
  Trash2,
  User,
  Users,
  Volume2,
} from "lucide-react";
import RiskMap from "../RiskMap";
import { PREPAREDNESS_ITEMS } from "../../utils/advisoryQA";
import {
  buildLocalDualAdvisory,
  registerNewPlot,
  runRiskEvaluation,
} from "../../services/api";
import { formatPhoneE164, normalizePhone10 } from "../../utils/routing";
import { speakVoiceText, stopVoicePlayback } from "../../utils/voice";
import { PastoralTopBar } from "../ui/PastoralChrome";
import EditPlotModal from "../EditPlotModal";

const PRIMARY_NAV_ITEMS = [
  { id: "overview", label: "Village Overview", shortLabel: "Overview", icon: MapPin },
  { id: "farmers", label: "Farmers & Plots", shortLabel: "Farmers", icon: Users },
  { id: "broadcast", label: "Broadcast Alert", shortLabel: "Broadcast", icon: Megaphone },
  { id: "impact", label: "Risk & Impact Summary", shortLabel: "Impact", icon: BarChart3 },
];

const MORE_NAV_ITEMS = [
  { id: "reports", label: "Reports", shortLabel: "Reports", icon: FileText },
  { id: "profile", label: "Profile & Settings", shortLabel: "Profile & Settings", icon: User },
];

const RISK_STYLE = {
  CRITICAL_FROST: {
    label: "Critical Frost",
    badge: "bg-[#FEF2F2] text-[#E8503E] border-[#E8503E]/40",
    dot: "bg-[#E8503E]",
  },
  BLIGHT_WATCH: {
    label: "Blight Watch",
    badge: "bg-[#FFF7EB] text-[#92400E] border-[#FEC84B]/80",
    dot: "bg-[#FEC84B]",
  },
  SAFE: {
    label: "Safe",
    badge: "bg-[#DFF2DB]/80 text-[#0F5E2E] border-[#2E8B57]/35",
    dot: "bg-[#2E8B57]",
  },
};

const WAVE_BARS = [24, 52, 78, 40, 88, 58, 84, 36, 70, 50, 82, 42, 64, 34, 56, 46];

export default function SarpanchDashboard({
  plots,
  clusterOffsets,
  feedbackHistory,
  checklistsByPlot = {},
  sarpanchProfile,
  selectedPlotId,
  onSelectPlot,
  onEvaluationComplete,
  onPlotCreated,
  onPlotUpdated,
  onPlotDeleted,
  onLogout,
  isOnline,
}) {
  const [activeTab, setActiveTab] = useState("overview");
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [addFarmerOpen, setAddFarmerOpen] = useState(false);
  const [simControlsOpen, setSimControlsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [quickFarmer, setQuickFarmer] = useState({
    farmer_name: "",
    phone_number: "",
    land_name: "",
    crop_type: "Potato",
    growth_stage: "Tuber/Pod",
    area_value: "1.5",
  });
  const [addingFarmer, setAddingFarmer] = useState(false);
  const [editingPlot, setEditingPlot] = useState(null);

  // Simulator / Broadcast state
  const [tempC, setTempC] = useState(2.5);
  const [rhPct, setRhPct] = useState(88);
  const [windKmh, setWindKmh] = useState(2.2);
  const [dialect, setDialect] = useState("hindi");
  const [simResult, setSimResult] = useState(null);
  const [evaluating, setEvaluating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [summaryLang, setSummaryLang] = useState("hi");
  const [summaryPlaying, setSummaryPlaying] = useState(false);
  const [summarySentMsg, setSummarySentMsg] = useState("");
  const [broadcastSentMsg, setBroadcastSentMsg] = useState("");

  const scopedPlots = useMemo(() => {
    if (!sarpanchProfile?.district && !sarpanchProfile?.village) return plots;
    const targetCluster = sarpanchProfile.district && sarpanchProfile.village
      ? `${sarpanchProfile.district.toLowerCase().replace(/\s+/g, "-")}-${sarpanchProfile.village.toLowerCase().replace(/\s+/g, "-")}`
      : "";
    const matched = plots.filter(
      (p) =>
        (targetCluster && p.cluster_id === targetCluster) ||
        (sarpanchProfile.district &&
          p.district?.toLowerCase() === sarpanchProfile.district.toLowerCase())
    );
    return matched.length > 0 ? matched : plots;
  }, [plots, sarpanchProfile]);

  const selectedPlot = scopedPlots.find((p) => p.plot_id === selectedPlotId) || scopedPlots[0];
  const selectedEv = selectedPlot?.evaluation || {};
  const selectedRisk = RISK_STYLE[selectedEv.risk_level || "SAFE"] || RISK_STYLE.SAFE;

  const activeAlertsCount = scopedPlots.filter(
    (p) => p.evaluation?.risk_level && p.evaluation.risk_level !== "SAFE"
  ).length;
  const frostCount = scopedPlots.filter((p) => p.evaluation?.risk_level === "CRITICAL_FROST").length;
  const blightCount = scopedPlots.filter((p) => p.evaluation?.risk_level === "BLIGHT_WATCH").length;
  const safeCount = scopedPlots.filter((p) => (p.evaluation?.risk_level || "SAFE") === "SAFE").length;

  const consolidatedPhonesCount = useMemo(() => {
    return new Set(scopedPlots.map((p) => normalizePhone10(p.phone_number) || p.phone_number)).size;
  }, [scopedPlots]);

  const totalSavingsInr = clusterOffsets.reduce(
    (sum, c) => sum + Number(c.estimated_savings_inr || 0),
    0
  );

  const filteredPlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scopedPlots;
    return scopedPlots.filter(
      (p) =>
        p.farmer_name?.toLowerCase().includes(q) ||
        p.village?.toLowerCase().includes(q) ||
        p.crop_type?.toLowerCase().includes(q)
    );
  }, [scopedPlots, searchQuery]);

  const handleQuickAddFarmer = async (e) => {
    e.preventDefault();
    if (!quickFarmer.farmer_name.trim()) return;
    setAddingFarmer(true);
    const customPhone = normalizePhone10(quickFarmer.phone_number || "");
    const phoneE164 =
      customPhone.length === 10
        ? formatPhoneE164(customPhone)
        : formatPhoneE164(sarpanchProfile?.phone || "9835011201");
    const res = await registerNewPlot(
      {
        ...quickFarmer,
        phone_number: phoneE164,
        village: sarpanchProfile?.village || "Hilsa",
        district: sarpanchProfile?.district || "Nalanda",
        state: sarpanchProfile?.state || "Bihar",
        pin_code: "801302",
        area_unit: "bigha",
        dialect: "hindi",
        latitude: sarpanchProfile?.latitude ?? 25.3182,
        longitude: sarpanchProfile?.longitude ?? 85.2804,
        access_type: customPhone.length === 10 ? "individual" : "community_shared",
      },
      plots,
      clusterOffsets
    );
    onPlotCreated(res.plot);
    setQuickFarmer({
      farmer_name: "",
      phone_number: "",
      land_name: "",
      crop_type: "Potato",
      growth_stage: "Tuber/Pod",
      area_value: "1.5",
    });
    setAddingFarmer(false);
  };

  const handleRunBroadcastPreview = async () => {
    if (!selectedPlot) return;
    stopVoicePlayback();
    setIsPlaying(false);
    setBroadcastSentMsg("");
    setEvaluating(true);
    const deltaLocal =
      clusterOffsets.find((c) => c.cluster_id === selectedPlot.cluster_id)?.delta_local ?? 0;
    const res = await runRiskEvaluation({
      plot: { ...selectedPlot, dialect },
      deltaLocal,
      simulatorOverride: { temp_c: tempC, rh_pct: rhPct, wind_kmh: windKmh },
      allPlots: plots,
      clusterOffsets,
    });
    setSimResult(res);
    onEvaluationComplete(selectedPlot.plot_id, res.evaluation, dialect);
    setEvaluating(false);
  };

  const handleToggleVoice = (text) => {
    if (isPlaying) {
      stopVoicePlayback();
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
    speakVoiceText(text, {
      dialect,
      onEnd: () => setIsPlaying(false),
    });
  };

  const simAdvisory = simResult?.advisory_dispatch?.advisory;
  const fallbackAdv = selectedPlot ? buildLocalDualAdvisory(selectedPlot, selectedEv) : null;
  const previewText = simAdvisory?.display_text || fallbackAdv?.advisory?.display_text || "";

  const atRiskPlots = useMemo(
    () =>
      scopedPlots.filter((p) => {
        const r = p.evaluation?.risk_level;
        return r === "CRITICAL_FROST" || r === "BLIGHT_WATCH";
      }),
    [scopedPlots]
  );

  const villageSummaryText = useMemo(() => {
    if (atRiskPlots.length === 0) {
      return summaryLang === "en"
        ? "FasalKavach Village Summary: All village plots are SAFE tonight. No frost or blight intervention needed."
        : "फसलकवच ग्राम सारांश: आज रात गाँव के सभी खेत सुरक्षित हैं। किसी सिंचाई या छिड़काव चेतावनी की आवश्यकता नहीं है।";
    }
    if (summaryLang === "en") {
      const lines = atRiskPlots.map((p) => {
        const r = p.evaluation?.risk_level;
        const label = r === "CRITICAL_FROST" ? "Critical Frost" : "Blight Watch";
        const act =
          r === "CRITICAL_FROST"
            ? "Light irrigation before 7 PM"
            : "Avoid urea; check leaves AM";
        return `• ${p.farmer_name} (${p.crop_type}, ${p.village}): ${label} — ${act}`;
      });
      return `FasalKavach Village Alert (${atRiskPlots.length} at-risk farmers):\n${lines.join(
        "\n"
      )}`;
    }
    const cropHi = { Potato: "आलू", Mustard: "सरसों", Tomato: "टमाटर", Peas: "मटर" };
    const linesHi = atRiskPlots.map((p) => {
      const r = p.evaluation?.risk_level;
      const riskHi = r === "CRITICAL_FROST" ? "गंभीर पाला" : "झुलसा निगरानी";
      const actHi =
        r === "CRITICAL_FROST"
          ? "शाम 7 बजे से पहले हल्की सिंचाई करें"
          : "यूरिया न डालें, सुबह पत्ता जांचें";
      return `• ${p.farmer_name} (${cropHi[p.crop_type] || p.crop_type}, ${
        p.village
      }): ${riskHi} — ${actHi}`;
    });
    return `फसलकवच ग्राम अलर्ट (${atRiskPlots.length} किसान सतर्क):\n${linesHi.join("\n")}`;
  }, [atRiskPlots, summaryLang]);

  const handlePlayVillageSummary = () => {
    if (summaryPlaying) {
      stopVoicePlayback();
      setSummaryPlaying(false);
      return;
    }
    stopVoicePlayback();
    setIsPlaying(false);
    setSummaryPlaying(true);
    speakVoiceText(villageSummaryText, {
      dialect: summaryLang === "en" ? "english" : "hindi",
      onEnd: () => setSummaryPlaying(false),
    });
  };

  const renderVillageBroadcastCard = () => (
    <section className="bg-white rounded-2xl border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#DFF2DB] text-[#2E8B57] flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F2E1A] leading-snug">
              Send Village Voice Summary
            </h2>
            <p className="text-[11px] sm:text-xs text-[#475569]">
              Auto-compiled regional digest for {atRiskPlots.length} at-risk farmer
              {atRiskPlots.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center bg-[#DFF2DB] p-0.5 rounded-lg border border-[#E5E7EB]">
          {[
            { id: "hi", label: "हिंदी" },
            { id: "en", label: "English" },
          ].map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() => setSummaryLang(lang.id)}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-bold transition font-devanagari ${
                summaryLang === lang.id
                  ? "bg-white text-[#2E8B57] shadow-sm"
                  : "text-[#475569]"
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-[#FFF7EB] border border-[#FEC84B]/50 p-3 text-xs sm:text-sm whitespace-pre-line font-devanagari text-[#0F2E1A] leading-relaxed max-h-32 overflow-y-auto">
        {villageSummaryText}
        <p className="mt-1.5 pt-1.5 border-t border-[#FEC84B]/40 text-[11px] font-semibold text-[#0F5E2E]">
          FasalKavach · Aapki Fasal, Hamara Suraksha Saathi
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handlePlayVillageSummary}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs sm:text-sm font-bold text-white inline-flex items-center justify-center gap-2 transition ${
            summaryPlaying ? "bg-[#E8503E]" : "bg-[#2E8B57] hover:bg-[#0F5E2E]"
          }`}
        >
          {summaryPlaying ? <Square className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          <span>{summaryPlaying ? "Stop Voice Summary" : "Play Voice Summary"}</span>
        </button>

        <a
          href={`https://wa.me/?text=${encodeURIComponent(
            `${villageSummaryText}\n\n— FasalKavach: Aapki Fasal, Hamara Suraksha Saathi`
          )}`}
          target="_blank"
          rel="noreferrer"
          onClick={() =>
            setSummarySentMsg(
              `Village digest prepared for ${atRiskPlots.length} at-risk farmer(s).`
            )
          }
          className="min-h-[44px] px-3.5 rounded-xl bg-[#0F5E2E] hover:bg-[#2E8B57] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition"
        >
          <Send className="w-4 h-4" />
          <span>Share Village Broadcast</span>
        </a>
      </div>

      {summarySentMsg && (
        <p className="text-xs font-bold text-[#16A34A] flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{summarySentMsg}</span>
        </p>
      )}
    </section>
  );

  return (
    <div className="min-h-screen overflow-y-auto bg-[#F8FBF9] text-[#0F2E1A] flex flex-col">
      <PastoralTopBar
        isOnline={isOnline}
        onGoHome={() => {
          setActiveTab("overview");
          setMoreMenuOpen(false);
        }}
        rightSlot={
          <button
            type="button"
            onClick={() => {
              stopVoicePlayback();
              onLogout();
            }}
            aria-label="Log out"
            title="Log out"
            className="w-9 h-9 sm:w-auto sm:h-10 sm:px-3 rounded-xl bg-white hover:bg-[#FEF2F2] border border-[#E5E7EB] text-xs font-bold text-[#DC2626] inline-flex items-center justify-center gap-1.5 transition shrink-0"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Log out</span>
          </button>
        }
      />

      <div className="max-w-5xl w-full mx-auto px-3 sm:px-5 pt-4 pb-24 space-y-3.5 flex-1">
        {/* Main Content */}
        <div className="w-full">
          <div className="w-full space-y-3.5">
            {/* TAB 1: VILLAGE OVERVIEW */}
            {activeTab === "overview" && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                  <div className="lg:col-span-7">{renderVillageBroadcastCard()}</div>

                  {selectedPlot && (
                    <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="text-sm sm:text-base font-extrabold text-[#0F2E1A] truncate">
                            {selectedPlot.farmer_name}
                          </h2>
                          <p className="text-xs text-[#475569]">
                            {selectedPlot.crop_type} ({selectedPlot.growth_stage}) ·{" "}
                            {selectedPlot.village}, {selectedPlot.district}
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold shrink-0 whitespace-nowrap ${selectedRisk.badge}`}
                        >
                          {selectedRisk.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                          <p className="text-[11px] text-[#475569]">City Forecast</p>
                          <p className="font-extrabold text-[#0F2E1A] mt-0.5">
                            {selectedEv.city_forecast_temp ?? 7.5}°C (Safe)
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#DFF2DB] border border-[#2E8B57]/25 p-2.5">
                          <p className="text-[11px] text-[#2E8B57]">Village Ground Min</p>
                          <p className="font-extrabold text-[#0F2E1A] mt-0.5">
                            {selectedEv.adjusted_t_min ?? 3.0}°C (Dew {selectedEv.dew_point ?? 1.6}°C)
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] px-3 py-2 text-xs text-[#475569]">
                        <strong className="text-[#0F2E1A]">Action Window:</strong>{" "}
                        {selectedEv.safe_window?.action_window || "4:30 PM – 6:30 PM"}
                      </div>

                      {(selectedEv.risk_level === "CRITICAL_FROST" ||
                        selectedEv.risk_level === "BLIGHT_WATCH") && (
                        <div className="rounded-xl bg-[#DFF2DB] border border-[#2E8B57]/20 px-3 py-2 flex items-center justify-between text-[11px] font-bold text-[#0F5E2E]">
                          <span>Preparedness Compliance</span>
                          <span>
                            {
                              PREPAREDNESS_ITEMS.filter(
                                (it) => checklistsByPlot[selectedPlot.plot_id]?.[it.id]
                              ).length
                            }
                            /3 Done
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Collapsible Village Microclimate Risk Map Dropdown */}
                <section className="bg-white rounded-2xl border border-[#E5E7EB] shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setMapOpen((v) => !v)}
                    aria-expanded={mapOpen}
                    className="w-full min-h-[48px] px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#F8FBF9] transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-xs sm:text-sm font-extrabold text-[#0F2E1A] leading-snug">
                          Village Microclimate Risk Map
                        </span>
                        <span className="block text-[11px] text-[#475569] font-devanagari leading-snug">
                          गाँव का मौसम और जोखिम नक्शा
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#DFF2DB]/80 text-[#0F5E2E] whitespace-nowrap">
                        {scopedPlots.length} Plots
                      </span>
                      {mapOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#475569]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#475569]" />
                      )}
                    </span>
                  </button>

                  {mapOpen && (
                    <div className="p-3 sm:p-4 pt-1 border-t border-[#E5E7EB]">
                      <RiskMap
                        plots={scopedPlots}
                        selectedPlotId={selectedPlot?.plot_id}
                        onSelectPlot={onSelectPlot}
                        variant="light"
                      />
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* TAB 2: FARMERS & PLOTS */}
            {activeTab === "farmers" && (
              <div className="space-y-3.5">
                <section className="bg-white rounded-2xl border border-[#E5E7EB] shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAddFarmerOpen((v) => !v)}
                    aria-expanded={addFarmerOpen}
                    className="w-full min-h-[48px] px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#F8FBF9] transition"
                  >
                    <span className="text-xs sm:text-sm font-extrabold text-[#0F2E1A] inline-flex items-center gap-2">
                      <Plus className="w-4 h-4 text-[#2E8B57]" />
                      Add New Farmer to Village
                    </span>
                    {addFarmerOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#475569]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#475569]" />
                    )}
                  </button>

                  {addFarmerOpen && (
                    <form
                      onSubmit={handleQuickAddFarmer}
                      className="p-3.5 sm:p-4 pt-2 border-t border-[#E5E7EB] flex flex-wrap items-end gap-2.5"
                    >
                      <div className="w-full sm:flex-1 min-w-0">
                        <label className="block text-[11px] font-bold text-[#475569] mb-1">
                          Farmer Name
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g., Mohan Mahto"
                          value={quickFarmer.farmer_name}
                          onChange={(e) =>
                            setQuickFarmer({ ...quickFarmer, farmer_name: e.target.value })
                          }
                          className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3 text-sm"
                        />
                      </div>
                      <div className="w-full sm:w-40 min-w-0">
                        <label className="block text-[11px] font-bold text-[#475569] mb-1">
                          Farmer Phone (opt.)
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          placeholder="10-digit mobile"
                          value={quickFarmer.phone_number}
                          onChange={(e) =>
                            setQuickFarmer({
                              ...quickFarmer,
                              phone_number: normalizePhone10(e.target.value),
                            })
                          }
                          className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3 text-sm"
                        />
                      </div>
                      <div className="w-32">
                        <label className="block text-[11px] font-bold text-[#475569] mb-1">Crop</label>
                        <select
                          value={quickFarmer.crop_type}
                          onChange={(e) =>
                            setQuickFarmer({ ...quickFarmer, crop_type: e.target.value })
                          }
                          className="w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3 text-sm"
                        >
                          <option value="Potato">Potato</option>
                          <option value="Mustard">Mustard</option>
                          <option value="Tomato">Tomato</option>
                          <option value="Peas">Peas</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        disabled={addingFarmer}
                        className="min-h-[44px] px-4 rounded-xl bg-[#0F5E2E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        {addingFarmer ? "Adding..." : "Add Farmer"}
                      </button>
                    </form>
                  )}
                </section>

                <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3">
                  <div className="flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3">
                    <Search className="w-4 h-4 text-[#475569]" />
                    <input
                      type="text"
                      placeholder="Search farmer, village, or crop..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full min-h-[40px] bg-transparent text-xs sm:text-sm focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {filteredPlots.map((p) => {
                      const r = p.evaluation?.risk_level || "SAFE";
                      const st = RISK_STYLE[r] || RISK_STYLE.SAFE;
                      const doneCount = PREPAREDNESS_ITEMS.filter(
                        (it) => checklistsByPlot[p.plot_id]?.[it.id]
                      ).length;
                      const needsChecklist = r === "CRITICAL_FROST" || r === "BLIGHT_WATCH";
                      return (
                        <div
                          key={p.plot_id}
                          onClick={() => {
                            onSelectPlot(p.plot_id);
                            setActiveTab("overview");
                          }}
                          className="min-h-[60px] p-3 rounded-xl bg-[#F8FBF9] hover:bg-[#DFF2DB]/60 border border-[#E5E7EB] flex items-center justify-between gap-2 text-left transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-extrabold text-[#0F2E1A] truncate">
                              {p.farmer_name}
                              {p.land_name ? ` · ${p.land_name}` : ""}
                            </p>
                            <p className="text-[11px] text-[#475569] truncate">
                              {p.crop_type} ({p.growth_stage}) · {p.village}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${st.badge}`}
                            >
                              {st.label}
                            </span>
                            <div className="flex items-center gap-1">
                              {needsChecklist && (
                                <span
                                  className={`text-[10px] font-bold mr-1 ${
                                    doneCount === 3 ? "text-[#16A34A]" : "text-[#475569]"
                                  }`}
                                >
                                  {doneCount}/3
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label={`Edit ${p.farmer_name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPlot(p);
                                }}
                                className="p-1.5 rounded-lg bg-white hover:bg-[#DFF2DB] border border-[#E5E7EB] text-[#0F5E2E] transition"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${p.farmer_name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPlot(p);
                                }}
                                className="p-1.5 rounded-lg bg-white hover:bg-[#FEF2F2] border border-[#E5E7EB] text-[#DC2626] transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: BROADCAST ALERT (Single-Plot / Dialect Weather Broadcast only — Village Voice Summary stays in Overview) */}
            {activeTab === "broadcast" && (
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold text-[#0F2E1A] flex items-center gap-2">
                      <Sliders className="w-4 h-4 text-[#2E8B57]" />
                      Broadcast Alert &amp; Dialect Preview
                    </h2>
                    <p className="text-[11px] sm:text-xs text-[#475569]">
                      Target Plot: {selectedPlot?.farmer_name} · {selectedPlot?.crop_type} (
                      {selectedPlot?.village})
                    </p>
                  </div>
                </div>

                {/* Collapsible Weather Simulator Parameters Dropdown */}
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setSimControlsOpen((v) => !v)}
                    aria-expanded={simControlsOpen}
                    className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left"
                  >
                    <span className="text-xs font-bold text-[#0F2E1A]">
                      Adjust Weather Simulation
                    </span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-[#2E8B57]">
                        {tempC.toFixed(1)}°C · {rhPct}% · {windKmh.toFixed(1)} km/h
                      </span>
                      {simControlsOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#475569]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#475569]" />
                      )}
                    </span>
                  </button>

                  {simControlsOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 pt-2 border-t border-[#E5E7EB]">
                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Min Temp</span>
                          <span className="text-[#2E8B57]">{tempC.toFixed(1)}°C</span>
                        </div>
                        <input
                          type="range"
                          min="2"
                          max="10"
                          step="0.5"
                          value={tempC}
                          onChange={(e) => setTempC(parseFloat(e.target.value))}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Humidity</span>
                          <span className="text-[#2E8B57]">{rhPct}%</span>
                        </div>
                        <input
                          type="range"
                          min="60"
                          max="95"
                          step="1"
                          value={rhPct}
                          onChange={(e) => setRhPct(parseInt(e.target.value, 10))}
                          className="w-full"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] font-bold mb-1">
                          <span>Wind Speed</span>
                          <span className="text-[#2E8B57]">{windKmh.toFixed(1)} km/h</span>
                        </div>
                        <input
                          type="range"
                          min="2"
                          max="14"
                          step="0.5"
                          value={windKmh}
                          onChange={(e) => setWindKmh(parseFloat(e.target.value))}
                          className="w-full"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <select
                    value={dialect}
                    onChange={(e) => setDialect(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3 text-sm font-bold text-[#0F2E1A]"
                  >
                    <option value="hindi">Hindi (हिंदी)</option>
                    <option value="bhojpuri">Bhojpuri (भोजपुरी)</option>
                    <option value="maithili">Maithili (मैथिली)</option>
                    <option value="english">English</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleRunBroadcastPreview}
                    disabled={evaluating}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0F5E2E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <MessageSquare className="w-4 h-4" />
                    {evaluating ? "Evaluating..." : "Evaluate & Preview Alert"}
                  </button>
                </div>

                <div className="rounded-xl bg-[#DFF2DB] border border-[#2E8B57]/20 p-3.5 space-y-2.5">
                  <p className="text-xs sm:text-sm font-devanagari text-[#0F2E1A] leading-relaxed">
                    {previewText}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleVoice(previewText)}
                      className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 ${
                        isPlaying ? "bg-[#DC2626]" : "bg-[#2E8B57]"
                      }`}
                    >
                      {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {isPlaying ? "Stop" : "Play Voice Preview"}
                    </button>
                    <div className="flex-1 flex items-center gap-1 h-6">
                      <Volume2 className="w-4 h-4 text-[#2E8B57] mr-1" />
                      {WAVE_BARS.map((h, i) => (
                        <span
                          key={i}
                          style={{ height: isPlaying ? `${h}%` : `${Math.round(h * 0.4)}%` }}
                          className={`w-1 rounded-full ${
                            isPlaying ? "bg-[#2E8B57] animate-pulse" : "bg-[#2E8B57]/25"
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setBroadcastSentMsg(
                          `Consolidated voice & SMS alert queued for ${consolidatedPhonesCount} village phones.`
                        )
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#0F5E2E] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send Village Broadcast
                    </button>
                  </div>
                </div>

                {broadcastSentMsg && (
                  <div className="rounded-xl bg-[#F0FDF4] border border-[#16A34A]/30 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-[#16A34A] flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{broadcastSentMsg}</span>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: RISK & IMPACT SUMMARY */}
            {activeTab === "impact" && (
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3.5 sm:p-4 shadow-sm space-y-3">
                <h2 className="text-sm sm:text-base font-extrabold text-[#0F2E1A]">
                  Cluster Risk Calibration &amp; Savings Impact
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {clusterOffsets.map((c) => (
                    <div
                      key={c.cluster_id}
                      className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3 flex items-center justify-between"
                    >
                      <div>
                        <p className="text-xs sm:text-sm font-extrabold text-[#0F2E1A]">
                          {c.block}, {c.district}
                        </p>
                        <p className="text-[11px] text-[#475569]">
                          Offset: {c.delta_local > 0 ? `+${c.delta_local}` : c.delta_local}°C ·
                          Reports: {c.total_reports}
                        </p>
                      </div>
                      <span className="text-xs sm:text-sm font-extrabold text-[#16A34A]">
                        ₹{Number(c.estimated_savings_inr || 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 5: REPORTS */}
            {activeTab === "reports" && (
              <div className="space-y-3.5">
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 sm:p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold text-[#475569]">Active Alerts</p>
                    <p className="text-lg sm:text-xl font-extrabold text-[#E8503E] mt-0.5">
                      {activeAlertsCount}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 sm:p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold text-[#475569]">Farmers Protected</p>
                    <p className="text-lg sm:text-xl font-extrabold text-[#0F5E2E] mt-0.5">
                      {scopedPlots.length}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 sm:p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold text-[#475569]">
                      Consolidated SMS Sent
                    </p>
                    <p className="text-lg sm:text-xl font-extrabold text-[#0F2E1A] mt-0.5">
                      {consolidatedPhonesCount}
                    </p>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 sm:p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold text-[#475569]">Crop Value Saved</p>
                    <p className="text-lg sm:text-xl font-extrabold text-[#2E8B57] mt-0.5 flex items-center gap-0.5">
                      <IndianRupee className="w-4 h-4" />
                      {totalSavingsInr.toLocaleString("en-IN")}
                    </p>
                  </div>
                </section>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 flex items-center gap-2.5">
                    <ThermometerSnowflake className="w-5 h-5 text-[#DC2626]" />
                    <div>
                      <p className="text-[11px] text-[#475569]">Critical Frost</p>
                      <p className="text-lg font-extrabold text-[#0F2E1A]">{frostCount}</p>
                    </div>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 flex items-center gap-2.5">
                    <CloudFog className="w-5 h-5 text-[#D97706]" />
                    <div>
                      <p className="text-[11px] text-[#475569]">Blight Watch</p>
                      <p className="text-lg font-extrabold text-[#0F2E1A]">{blightCount}</p>
                    </div>
                  </div>
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-3 flex items-center gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-[#16A34A]" />
                    <div>
                      <p className="text-[11px] text-[#475569]">Safe Plots</p>
                      <p className="text-lg font-extrabold text-[#0F2E1A]">{safeCount}</p>
                    </div>
                  </div>
                </div>

                {/* Collapsible Morning Check Feedback Log Dropdown */}
                <section className="bg-white rounded-2xl border border-[#E5E7EB] shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setFeedbackOpen((v) => !v)}
                    aria-expanded={feedbackOpen}
                    className="w-full min-h-[48px] px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#F8FBF9] transition"
                  >
                    <span className="text-xs sm:text-sm font-extrabold text-[#0F2E1A]">
                      Recent Morning Check Feedback
                    </span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#DFF2DB]/80 text-[#0F5E2E]">
                        {feedbackHistory.length} Reports
                      </span>
                      {feedbackOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#475569]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#475569]" />
                      )}
                    </span>
                  </button>

                  {feedbackOpen && (
                    <div className="p-3.5 sm:p-4 pt-1 border-t border-[#E5E7EB] space-y-2">
                      {feedbackHistory.map((fb) => (
                        <div
                          key={fb.feedback_id}
                          className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#0F2E1A] truncate">{fb.farmer_name}</p>
                            <p className="text-[11px] text-[#475569] truncate">
                              {fb.village} · {fb.irrigation_done ? "Irrigated" : "Not irrigated"}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              fb.outcome === "FROST_SEEN"
                                ? "bg-[#FEF2F2] text-[#DC2626]"
                                : "bg-[#F0FDF4] text-[#16A34A]"
                            }`}
                          >
                            {fb.outcome === "FROST_SEEN" ? "Frost Seen" : "Crop Safe"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* TAB 6: PROFILE & SETTINGS */}
            {activeTab === "profile" && (
              <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 shadow-sm space-y-3.5 max-w-lg">
                <h2 className="text-sm sm:text-base font-extrabold text-[#0F2E1A]">
                  Sarpanch Profile &amp; Panchayat
                </h2>
                <div className="space-y-1.5 text-xs sm:text-sm text-[#475569]">
                  <p>
                    <strong className="text-[#0F2E1A]">Name:</strong>{" "}
                    {sarpanchProfile?.name || "Sarpanch Mukesh Verma"}
                  </p>
                  <p>
                    <strong className="text-[#0F2E1A]">Location:</strong>{" "}
                    {sarpanchProfile?.village || "Hilsa"}, {sarpanchProfile?.district || "Nalanda"}
                  </p>
                  <p>
                    <strong className="text-[#0F2E1A]">Phone:</strong> +91{" "}
                    {sarpanchProfile?.phone || "9835011201"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopVoicePlayback();
                    onLogout();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#FEF2F2] text-[#DC2626] text-xs sm:text-sm font-bold inline-flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Log out to Home
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Outside-click backdrop for Three-Dots Menu */}
      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/10"
          aria-hidden="true"
          onClick={() => setMoreMenuOpen(false)}
        />
      )}

      {/* Bottom Navigation Bar (4 Primary Items + 3-Dots Overflow Menu for 2 Extra Items) */}
      <nav
        aria-label="Sarpanch Dashboard Navigation"
        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5E7EB] shadow-[0_-4px_20px_rgba(15,94,46,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="relative max-w-3xl mx-auto grid grid-cols-5 h-16 px-1 sm:px-3">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMoreMenuOpen(false);
                }}
                className={`min-h-[48px] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 px-1 sm:px-2 rounded-xl my-1 text-[11px] sm:text-xs font-bold transition ${
                  active
                    ? "bg-[#DFF2DB]/80 text-[#0F5E2E]"
                    : "text-[#475569] hover:text-[#0F2E1A] hover:bg-[#F8FBF9]"
                }`}
              >
                <Icon className={`w-5 h-5 sm:w-4 sm:h-4 shrink-0 ${active ? "stroke-[2.4]" : ""}`} />
                <span className="truncate max-w-full leading-none sm:hidden">{item.shortLabel}</span>
                <span className="hidden sm:inline truncate leading-none">{item.shortLabel}</span>
              </button>
            );
          })}

          {/* Three Dots ("More") Button */}
          <div className="relative flex items-center justify-center">
            {moreMenuOpen && (
              <div
                role="menu"
                aria-label="More Sarpanch Options"
                className="absolute bottom-full right-1 sm:right-0 mb-2.5 w-52 bg-white rounded-2xl border border-[#E5E7EB] shadow-xl p-1.5 space-y-1 z-50"
              >
                {MORE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMoreMenuOpen(false);
                      }}
                      className={`w-full min-h-[48px] px-3.5 rounded-xl text-sm font-bold flex items-center gap-2.5 text-left transition ${
                        active
                          ? "bg-[#0F5E2E] text-white"
                          : "text-[#0F2E1A] hover:bg-[#DFF2DB]/60"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((v) => !v)}
              className={`w-full min-h-[48px] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 px-1 sm:px-2 rounded-xl my-1 text-[11px] sm:text-xs font-bold transition ${
                MORE_NAV_ITEMS.some((m) => m.id === activeTab) || moreMenuOpen
                  ? "bg-[#DFF2DB]/80 text-[#0F5E2E]"
                  : "text-[#475569] hover:text-[#0F2E1A] hover:bg-[#F8FBF9]"
              }`}
            >
              <MoreHorizontal className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate max-w-full leading-none">More</span>
            </button>
          </div>
        </div>
      </nav>

      <EditPlotModal
        isOpen={Boolean(editingPlot)}
        plot={editingPlot}
        role="sarpanch"
        theme="light"
        onClose={() => setEditingPlot(null)}
        onSave={async (plotId, payload) => {
          if (onPlotUpdated) await onPlotUpdated(plotId, payload);
        }}
        onDelete={async (plotId) => {
          if (onPlotDeleted) await onPlotDeleted(plotId);
        }}
      />
    </div>
  );
}
