import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudFog,
  CloudSun,
  Droplets,
  Leaf,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  PlusCircle,
  Share2,
  Sprout,
  Square,
  Thermometer,
  ThermometerSnowflake,
  Trash2,
  User,
  Users,
  Volume2,
  Wind,
  XCircle,
} from "lucide-react";
import {
  buildLocalDualAdvisory,
  loadOfflineAdvisoryCache,
  saveOfflineAdvisoryCache,
} from "../../services/api";
import {
  PREPAREDNESS_ITEMS,
  computeDayWindowSlots,
} from "../../utils/advisoryQA";
import { formatDisplayPhone, normalizePhone10 } from "../../utils/routing";
import {
  playAdvisoryAudio,
  stopAdvisoryAudio,
  subscribeAudioPlayer,
} from "../../utils/audioPlayer";
import { MorningCheckContent } from "../morning/MorningCheck";
import { PastoralTopBar } from "../ui/PastoralChrome";
import EditPlotModal from "../EditPlotModal";
import FasalSalahChat from "./FasalSalahChat";

const STATUS_META = {
  SAFE: {
    label: "Safe",
    labelHi: "सुरक्षित",
    bg: "bg-[#DFF2DB]/75",
    border: "border-[#2E8B57]/35",
    text: "text-[#0F5E2E]",
    dot: "bg-[#2E8B57]",
    guidanceHi: "आज रात मौसम सामान्य रहेगा — सिंचाई या छिड़काव की चिंता नहीं",
    icon: CheckCircle2,
  },
  BLIGHT_WATCH: {
    label: "Blight Watch",
    labelHi: "झुलसा निगरानी",
    bg: "bg-[#FFF7EB]",
    border: "border-[#FEC84B]/80",
    text: "text-[#92400E]",
    dot: "bg-[#FEC84B]",
    guidanceHi: "आज यूरिया न डालें और कल सुबह पत्तियों की जांच करें",
    icon: CloudFog,
  },
  CRITICAL_FROST: {
    label: "Critical Frost",
    labelHi: "गंभीर पाला",
    bg: "bg-[#FEF2F2]",
    border: "border-[#E8503E]/45",
    text: "text-[#E8503E]",
    dot: "bg-[#E8503E]",
    guidanceHi: "फसल बचाने के लिए आज शाम 7 बजे से पहले हल्की सिंचाई करें",
    icon: ThermometerSnowflake,
  },
};

const LISTEN_TEXT = {
  hindi: "Listen in Hindi / सुनें",
  bhojpuri: "Listen in Bhojpuri / सुनीं",
  maithili: "Listen in Maithili / सुनू",
  english: "Listen Advisory",
};

const CROP_HI = {
  Potato: "आलू",
  Mustard: "सरसों",
  Tomato: "टमाटर",
  Peas: "मटर",
};

const WAVE_BARS = [28, 54, 82, 42, 92, 64, 80, 38, 72, 52, 86, 44, 68, 36, 60, 48];

const BOTTOM_TABS = [
  { id: "plots", label: "My Plot(s)", icon: Sprout },
  { id: "weather", label: "Weather & Alerts", icon: CloudSun },
  { id: "advisory", label: "Crop Advisory", icon: Leaf },
  { id: "verify", label: "Morning Check", icon: CheckSquare },
  { id: "profile", label: "Profile & Settings", icon: User },
];

export function inferAccessType(matchingPlots, accountMeta) {
  if (accountMeta?.access_type) return accountMeta.access_type;
  if (matchingPlots.length <= 1) return "individual";
  const uniqueOwners = new Set(
    matchingPlots.map((p) => (p.farmer_name || "").trim().toLowerCase())
  );
  return uniqueOwners.size > 1 ? "community_shared" : "individual_multi_plot";
}

export default function FarmerDashboard({
  plots,
  clusterOffsets,
  farmerPhone,
  accountMeta,
  selectedPlotId,
  onSelectPlot,
  checklistsByPlot = {},
  onToggleChecklistItem,
  onUpdatePlotDialect,
  onPlotUpdated,
  onPlotDeleted,
  onAddMorePlots,
  onOpenLeafTriage,
  onFeedbackRecorded,
  onLogout,
  isOnline,
  canInstall,
  isInstalled,
  onPromptInstall,
}) {
  const [activeTab, setActiveTab] = useState("plots");
  const [mobileWeatherOpen, setMobileWeatherOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [sprayWindowOpen, setSprayWindowOpen] = useState(false);
  const [smsExpanded, setSmsExpanded] = useState(false);
  const [editingPlot, setEditingPlot] = useState(null);
  const [audioState, setAudioState] = useState({
    activeId: null,
    isPlaying: false,
    mode: "idle",
    progress: 0,
    message: "",
  });

  useEffect(() => subscribeAudioPlayer(setAudioState), []);
  useEffect(() => () => stopAdvisoryAudio(), []);

  const heroPlaying = audioState.isPlaying && audioState.activeId === "hero-advisory";
  const smsPlaying = audioState.isPlaying && audioState.activeId === "sms-advisory";
  const unsupportedNotice =
    audioState.mode === "unsupported" ? audioState.message : "";

  const handleChangeTab = (tabId) => {
    stopAdvisoryAudio();
    setActiveTab(tabId);
  };

  const cleanPhone = normalizePhone10(farmerPhone);
  const matchingPlots = plots.filter(
    (p) => normalizePhone10(p.phone_number) === cleanPhone
  );

  const accessType = inferAccessType(matchingPlots, accountMeta);
  const activePlot =
    matchingPlots.find((p) => p.plot_id === selectedPlotId) || matchingPlots[0] || null;

  const cachedPayload = activePlot ? loadOfflineAdvisoryCache(activePlot.plot_id) : null;
  const ev = activePlot?.evaluation || cachedPayload?.evaluation || {};
  const riskLevel = ev.risk_level || "SAFE";
  const status = STATUS_META[riskLevel] || STATUS_META.SAFE;
  const StatusIcon = status.icon;

  const advisoryBundle = activePlot
    ? buildLocalDualAdvisory(activePlot, ev)
    : cachedPayload?.advisoryBundle || null;

  useEffect(() => {
    if (activePlot?.plot_id && advisoryBundle) {
      saveOfflineAdvisoryCache(activePlot.plot_id, ev, advisoryBundle);
    }
  }, [activePlot?.plot_id, ev.risk_level, ev.adjusted_t_min, activePlot?.dialect]);

  const dialect = (activePlot?.dialect || "hindi").toLowerCase();
  const voiceScript =
    ev?.display_text ||
    advisoryBundle?.advisory?.display_text ||
    advisoryBundle?.advisory?.polly_plain_text ||
    "";
  const apiBase = import.meta.env.VITE_API_BASE_URL || "";
  const hasRealBackendAudio =
    Boolean(ev?.audio_url && ev?.mock_audio === false) ||
    Boolean(ev?.s3_key && apiBase) ||
    Boolean(cachedPayload?.advisoryBundle?.audio?.mock_audio === false && cachedPayload?.advisoryBundle?.audio?.audio_url);
  const audioUrl =
    (ev?.audio_url && ev?.mock_audio === false ? ev.audio_url : "") ||
    (ev?.s3_key && apiBase && activePlot?.plot_id ? `${apiBase}/a/${activePlot.plot_id}` : "") ||
    advisoryBundle?.audio?.audio_url ||
    "";
  const isMockAudio = !hasRealBackendAudio;

  const handleToggleVoice = (sourceId = "hero-advisory") => {
    playAdvisoryAudio({
      id: sourceId,
      audioUrl,
      mockAudio: isMockAudio,
      text: voiceScript,
      dialect,
    });
  };

  const activeChecklist = checklistsByPlot[activePlot?.plot_id] || {};
  const checklistDoneCount = PREPAREDNESS_ITEMS.filter(
    (item) => activeChecklist[item.id]
  ).length;
  const dayWindowSlots = computeDayWindowSlots(ev);

  // Consolidated preview for multi-plot or community_shared
  const consolidatedLines = matchingPlots.map((p) => {
    const r = p.evaluation?.risk_level || "SAFE";
    const meta = STATUS_META[r] || STATUS_META.SAFE;
    return `${p.farmer_name}${p.land_name ? ` (${p.land_name})` : ""} — ${p.crop_type}: ${
      meta.label
    }`;
  });
  const consolidatedMessage = `फसलकवच दैनिक अलर्ट:\n${consolidatedLines.join("\n")}`;
  const whatsappUrl =
    accessType === "individual"
      ? advisoryBundle?.sms?.whatsapp_broadcast_url
      : `https://wa.me/?text=${encodeURIComponent(consolidatedMessage)}`;

  if (!activePlot) {
    return (
      <div className="min-h-screen overflow-y-auto bg-[#F8FBF9] flex flex-col">
        <PastoralTopBar isOnline={isOnline} onGoHome={onLogout} />
        <main className="flex-1 flex items-center justify-center px-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-[#E5E7EB] p-6 text-center space-y-4">
            <p className="text-lg font-extrabold text-[#0F2E1A]">
              No plots registered on {formatDisplayPhone(cleanPhone)}
            </p>
            <button
              type="button"
              onClick={onAddMorePlots}
              className="w-full min-h-[48px] rounded-xl bg-[#0F5E2E] text-white font-bold"
            >
              Register Your Farm Plot
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-y-auto bg-[#F8FBF9] text-[#0F2E1A] pb-24 md:pb-10">
      <PastoralTopBar
        isOnline={isOnline}
        onGoHome={() => handleChangeTab("plots")}
        canInstall={canInstall}
        isInstalled={isInstalled}
        onPromptInstall={onPromptInstall}
        rightSlot={
          <button
            type="button"
            onClick={() => {
              stopAdvisoryAudio();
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

      <main className={`w-full max-w-5xl mx-auto ${activeTab === "advisory" ? "px-2 sm:px-6 pt-2.5 sm:pt-3.5" : "px-3.5 sm:px-6 pt-3.5"} space-y-4`}>
        {/* Desktop 5-Tab Bar */}
        <nav
          aria-label="Farmer Dashboard Sections"
          className="hidden md:flex items-center justify-between gap-2 bg-white rounded-2xl border border-[#E5E7EB] p-1.5 shadow-sm"
        >
          {BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleChangeTab(tab.id)}
                className={`flex-1 min-h-[44px] px-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                  active
                    ? "bg-[#0F5E2E] text-white shadow-sm"
                    : "text-[#475569] hover:bg-[#DFF2DB]/60 hover:text-[#0F2E1A]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* TAB 1: MY PLOT(S) */}
        {activeTab === "plots" && (
          <div className="space-y-5">
            {/* Access-Type Specific Header Controls */}
            {accessType === "individual_multi_plot" && matchingPlots.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {matchingPlots.map((p, idx) => {
                  const r = p.evaluation?.risk_level || "SAFE";
                  const dot = (STATUS_META[r] || STATUS_META.SAFE).dot;
                  const sel = p.plot_id === activePlot.plot_id;
                  return (
                    <button
                      key={p.plot_id}
                      type="button"
                      onClick={() => {
                        stopAdvisoryAudio();
                        onSelectPlot(p.plot_id);
                      }}
                      className={`shrink-0 min-h-[48px] px-4 rounded-2xl border text-sm font-bold inline-flex items-center gap-2 transition ${
                        sel
                          ? "bg-[#DFF2DB] border-[#2E8B57] text-[#0F5E2E] shadow-sm"
                          : "bg-white border-[#E5E7EB] text-[#475569] hover:bg-[#DFF2DB]/60"
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
                      <span>
                        {p.land_name || `Plot ${String.fromCharCode(65 + idx)}`}: {p.crop_type}
                      </span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={onAddMorePlots}
                  className="shrink-0 min-h-[48px] px-3.5 rounded-2xl bg-white border border-[#E5E7EB] hover:bg-[#DFF2DB] text-sm font-bold text-[#2E8B57] inline-flex items-center gap-1.5 transition"
                >
                  <PlusCircle className="w-4 h-4" />
                  Add Plot
                </button>
              </div>
            )}

            {accessType === "community_shared" && (
              <section className="bg-white rounded-2xl border border-[#E5E7EB] p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F2E1A]">
                    <Users className="w-4 h-4 text-[#2E8B57]" />
                    <span>Managed Farmers &amp; Plots ({matchingPlots.length})</span>
                  </div>
                  <button
                    type="button"
                    onClick={onAddMorePlots}
                    className="min-h-[40px] px-3 rounded-xl bg-[#DFF2DB] text-xs font-bold text-[#2E8B57] inline-flex items-center gap-1"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Add Farmer Plot
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {matchingPlots.map((p) => {
                    const r = p.evaluation?.risk_level || "SAFE";
                    const m = STATUS_META[r] || STATUS_META.SAFE;
                    const sel = p.plot_id === activePlot.plot_id;
                    return (
                      <button
                        key={p.plot_id}
                        type="button"
                        onClick={() => {
                          stopAdvisoryAudio();
                          onSelectPlot(p.plot_id);
                        }}
                        className={`min-h-[56px] p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          sel
                            ? "bg-[#DFF2DB] border-[#2E8B57]"
                            : "bg-[#F8FBF9] border-[#E5E7EB] hover:bg-[#DFF2DB]/60"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#0F2E1A] truncate">
                            {p.farmer_name}
                          </p>
                          <p className="text-xs text-[#475569] truncate">
                            {p.crop_type} · {p.village}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${m.bg} ${m.text}`}
                        >
                          {m.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Hero Alert Card */}
              <section className="lg:col-span-7 bg-white rounded-2xl border border-[#E5E7EB] shadow-[0_6px_24px_-8px_rgba(15,46,26,0.08)] overflow-x-clip">
                <div className={`px-4 py-3 border-b ${status.bg} ${status.border} flex items-center justify-between gap-2`}>
                  <span className={`inline-flex items-center gap-1.5 text-sm font-extrabold ${status.text}`}>
                    <StatusIcon className="w-4 h-4 shrink-0" />
                    <span>{status.label}</span>
                    <span className="font-devanagari">· {status.labelHi}</span>
                  </span>
                  <span className="text-[11px] font-bold text-[#475569] truncate">
                    {activePlot.village}, {activePlot.district}
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-3.5">
                  <div>
                    <h1 className="text-lg sm:text-xl font-extrabold text-[#0F2E1A]">
                      {activePlot.farmer_name}
                      {activePlot.land_name ? ` · ${activePlot.land_name}` : ""}
                    </h1>
                    <p className="text-sm font-semibold text-[#475569] font-devanagari mt-0.5">
                      {activePlot.crop_type} ({CROP_HI[activePlot.crop_type] || activePlot.crop_type}) ·{" "}
                      {activePlot.growth_stage} · {activePlot.area_value} {activePlot.area_unit}
                    </p>
                  </div>

                  {/* Safe Action Window */}
                  <div className={`rounded-xl p-3 flex items-start gap-2.5 ${status.bg} border ${status.border}`}>
                    <Clock className={`w-4 h-4 shrink-0 mt-0.5 ${status.text}`} />
                    <div>
                      <p className="text-sm font-extrabold text-[#0F2E1A]">
                        {ev.safe_window?.action_window || "Safe window: 4:30 PM – 6:30 PM"}
                      </p>
                      <p className="text-xs sm:text-sm font-medium text-[#475569] font-devanagari mt-0.5">
                        {status.guidanceHi}
                      </p>
                    </div>
                  </div>

                  {/* Big Voice-First Action Button + Waveform */}
                  <div className="rounded-xl bg-[#DFF2DB]/55 border border-[#2E8B57]/25 p-3 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleVoice("hero-advisory")}
                        className={`min-h-[44px] px-4 rounded-xl text-sm font-bold text-white inline-flex items-center justify-center gap-2 transition shrink-0 ${
                          heroPlaying
                            ? "bg-[#E8503E] hover:bg-red-600"
                            : "bg-[#0F5E2E] hover:bg-[#2E8B57]"
                        }`}
                      >
                        {heroPlaying ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        <span className="font-devanagari">
                          {heroPlaying ? "Stop / रोकें" : LISTEN_TEXT[dialect] || LISTEN_TEXT.hindi}
                        </span>
                      </button>

                      <div className="flex items-center gap-2 flex-1 px-1">
                        <Volume2 className={`w-4 h-4 shrink-0 ${heroPlaying ? "text-[#2E8B57]" : "text-[#475569]"}`} />
                        <div className="flex-1 flex items-center justify-between gap-1 h-6">
                          {WAVE_BARS.map((h, i) => {
                            const barPct = ((i + 1) / WAVE_BARS.length) * 100;
                            const filled = heroPlaying && audioState.progress >= barPct;
                            return (
                              <span
                                key={i}
                                style={{
                                  height: heroPlaying
                                    ? `${Math.max(26, (h + (audioState.progress % 37) + i * 9) % 96)}%`
                                    : `${Math.round(h * 0.42)}%`,
                                }}
                                className={`w-1.5 rounded-full transition-all duration-200 ${
                                  heroPlaying
                                    ? filled
                                      ? "bg-[#0F5E2E]"
                                      : "bg-[#2E8B57]/70 animate-pulse"
                                    : "bg-[#2E8B57]/25"
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    {unsupportedNotice && (
                      <p className="text-xs text-[#D97706] font-medium">{unsupportedNotice}</p>
                    )}
                  </div>

                  {/* Preparedness Checklist Dropdown (Collapsed by default inside Critical Frost / Blight Watch) */}
                  {(riskLevel === "CRITICAL_FROST" || riskLevel === "BLIGHT_WATCH") && (
                    <div className="pt-2.5 border-t border-[#E5E7EB]">
                      <button
                        type="button"
                        onClick={() => setChecklistOpen((v) => !v)}
                        aria-expanded={checklistOpen}
                        className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#F8FBF9] hover:bg-[#DFF2DB]/55 border border-[#E5E7EB] flex items-center justify-between gap-2.5 transition"
                      >
                        <div className="min-w-0 text-left">
                          <span className="block text-xs sm:text-sm font-extrabold text-[#0F2E1A] leading-snug">
                            Preparedness Checklist
                          </span>
                          <span className="block text-[11px] sm:text-xs font-medium text-[#475569] font-devanagari leading-snug">
                            आज के ज़रूरी काम
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#DFF2DB] text-[#0F5E2E] whitespace-nowrap">
                            {checklistDoneCount}/3 Done
                          </span>
                          {checklistOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#475569]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#475569]" />
                          )}
                        </span>
                      </button>

                      {checklistOpen && (
                        <div className="mt-2 space-y-1.5">
                          {PREPAREDNESS_ITEMS.map((item) => {
                            const checked = Boolean(activeChecklist[item.id]);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => onToggleChecklistItem?.(activePlot.plot_id, item.id)}
                                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center gap-2.5 transition ${
                                  checked
                                    ? "bg-[#DFF2DB] border-[#2E8B57]/35 text-[#0F2E1A]"
                                    : "bg-[#F8FBF9] border-[#E5E7EB] text-[#475569] hover:bg-[#DFF2DB]/50"
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                                    checked
                                      ? "bg-[#2E8B57] border-[#2E8B57] text-white"
                                      : "bg-white border-[#CBD5E1]"
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                </span>
                                <span className="text-xs sm:text-sm font-semibold leading-snug font-devanagari">
                                  {item.en}{" "}
                                  <span className="text-[11px] text-[#475569] font-normal">
                                    · {item.hi}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 1-Tap WhatsApp Share + Leaf Check */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#2E8B57] hover:bg-[#0F5E2E] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span>Share on WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={onOpenLeafTriage}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#FFF7EB] hover:bg-[#DFF2DB]/70 border border-[#FEC84B]/70 text-[#0F5E2E] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Check Leaf Photo</span>
                    </button>
                  </div>

                  {/* Mobile-Only Compact Expandable Weather Details Accordion */}
                  <div className="lg:hidden pt-2 border-t border-[#E5E7EB]">
                    <button
                      type="button"
                      onClick={() => setMobileWeatherOpen((v) => !v)}
                      className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F8FBF9] hover:bg-[#DFF2DB]/45 border border-[#E5E7EB] flex items-center justify-between text-sm font-bold text-[#0F2E1A] transition"
                    >
                      <span className="inline-flex items-center gap-2">
                        <CloudSun className="w-4 h-4 text-[#2E8B57]" />
                        <span>Weather Details · मौसम विवरण</span>
                      </span>
                      {mobileWeatherOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#475569]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#475569]" />
                      )}
                    </button>
                    {mobileWeatherOpen && (
                      <div className="mt-3 space-y-3">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                            <p className="text-[11px] text-[#475569]">Min Temp</p>
                            <p className="text-sm font-extrabold text-[#0F2E1A]">
                              {ev.adjusted_t_min ?? 3.0}°C
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                            <p className="text-[11px] text-[#475569]">Humidity</p>
                            <p className="text-sm font-extrabold text-[#0F2E1A]">
                              {ev.relative_humidity_pct ?? 88}%
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                            <p className="text-[11px] text-[#475569]">Wind</p>
                            <p className="text-sm font-extrabold text-[#0F2E1A]">
                              {ev.wind_speed_kmh ?? 2.5} km/h
                            </p>
                          </div>
                        </div>
                        <p className="text-sm text-[#475569] font-devanagari bg-[#DFF2DB]/55 rounded-xl p-3">
                          {advisoryBundle?.advisory?.display_text}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {/* Desktop Right Column (Hidden on mobile/tablet to prevent duplicate stacked clutter) */}
              <aside className="hidden lg:block lg:col-span-5 space-y-4">
                {(accessType === "individual_multi_plot" || accessType === "community_shared") && (
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-sm space-y-2.5">
                    <h2 className="text-sm font-extrabold text-[#0F2E1A]">
                      {accessType === "community_shared"
                        ? "Village Digest Alert Preview"
                        : "Consolidated Household Alert"}
                    </h2>
                    <div className="rounded-xl bg-[#DFF2DB] p-3.5 text-sm whitespace-pre-line font-devanagari text-[#0F2E1A]">
                      {consolidatedMessage}
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-[#0F2E1A]">
                      Tonight&apos;s Conditions
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleChangeTab("weather")}
                      className="text-xs font-bold text-[#2E8B57] hover:underline"
                    >
                      Full Weather →
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                      <p className="text-xs text-[#475569]">Min Temp</p>
                      <p className="text-base font-extrabold text-[#0F2E1A]">
                        {ev.adjusted_t_min ?? 3.0}°C
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                      <p className="text-xs text-[#475569]">Humidity</p>
                      <p className="text-base font-extrabold text-[#0F2E1A]">
                        {ev.relative_humidity_pct ?? 88}%
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-2.5">
                      <p className="text-xs text-[#475569]">Wind</p>
                      <p className="text-base font-extrabold text-[#0F2E1A]">
                        {ev.wind_speed_kmh ?? 2.5} km/h
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-[#475569] font-devanagari bg-[#DFF2DB] rounded-xl p-3">
                    {advisoryBundle?.advisory?.display_text}
                  </p>
                </div>

                {/* Compact 4:00 PM SMS Preview (Collapsible) + Morning Check Shortcut */}
                {accessType === "individual" && (
                  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-4 shadow-sm space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setSmsExpanded((v) => !v)}
                      aria-expanded={smsExpanded}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <span className="text-sm font-extrabold text-[#0F2E1A] flex items-center gap-1.5">
                        <MessageSquare className="w-4 h-4 text-[#2E8B57]" />
                        <span>4:00 PM SMS Alert</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#DFF2DB] text-[#0F5E2E]">
                          Daily Backup
                        </span>
                        {smsExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[#475569]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#475569]" />
                        )}
                      </span>
                    </button>

                    {smsExpanded && (
                      <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3 text-xs font-devanagari text-[#0F2E1A] leading-relaxed space-y-1.5">
                        {(advisoryBundle?.sms?.primary_sms || "")
                          .split("\n")
                          .slice(0, 4)
                          .map((line, idx) => {
                            const urlMatch = line.match(/(?:https?:\/\/|fasalkavach\.in\/a\/)\S+/);
                            if (!urlMatch) {
                              return (
                                <p key={idx} className="break-words">
                                  {line}
                                </p>
                              );
                            }
                            const prefix = line.slice(0, urlMatch.index).trim();
                            return (
                              <p key={idx} className="flex flex-wrap items-center gap-1.5">
                                {prefix && <span>{prefix}</span>}
                                <button
                                  type="button"
                                  onClick={() => handleToggleVoice("sms-advisory")}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition ${
                                    smsPlaying
                                      ? "bg-[#FEF2F2] border-[#DC2626]/30 text-[#DC2626]"
                                      : "bg-white border-[#2E8B57]/25 text-[#2E8B57] hover:bg-[#DFF2DB]"
                                  }`}
                                >
                                  {smsPlaying ? (
                                    <Square className="w-3 h-3" />
                                  ) : (
                                    <Volume2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>{smsPlaying ? "Stop / रोकें" : "Listen · सुनें"}</span>
                                </button>
                              </p>
                            );
                          })}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleChangeTab("verify")}
                      className="w-full min-h-[44px] px-4 rounded-xl bg-[#DFF2DB]/75 hover:bg-[#DFF2DB] border border-[#2E8B57]/30 text-sm font-bold text-[#0F5E2E] inline-flex items-center justify-center gap-2 transition"
                    >
                      <CheckSquare className="w-4 h-4 shrink-0 text-[#2E8B57]" />
                      <span>Submit Morning Check · सुबह की जांच</span>
                    </button>
                  </div>
                )}
              </aside>
            </div>

            {/* Safe Spray & Irrigation Window Dropdown (Collapsed by default) */}
            <section className="bg-white rounded-2xl border border-[#E5E7EB] shadow-sm overflow-x-clip">
              <button
                type="button"
                onClick={() => setSprayWindowOpen((v) => !v)}
                aria-expanded={sprayWindowOpen}
                className="w-full min-h-[52px] px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5 text-left hover:bg-[#F8FBF9] transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#DFF2DB] text-[#0F5E2E] flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-extrabold text-[#0F2E1A] leading-snug">
                      Safe Spray &amp; Irrigation Window
                    </span>
                    <span className="block text-[11px] sm:text-xs font-medium text-[#475569] font-devanagari leading-snug">
                      सिंचाई और छिड़काव का सही समय
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                      riskLevel === "CRITICAL_FROST"
                        ? "bg-[#DFF2DB]/75 text-[#0F5E2E] border-[#2E8B57]/30"
                        : riskLevel === "BLIGHT_WATCH"
                        ? "bg-[#FFF7EB] text-[#92400E] border-[#FEC84B]/80"
                        : "bg-[#DFF2DB]/75 text-[#0F5E2E] border-[#2E8B57]/30"
                    }`}
                  >
                    {riskLevel === "CRITICAL_FROST"
                      ? "Best: Evening"
                      : riskLevel === "BLIGHT_WATCH"
                      ? "Hold Spray"
                      : "Morning / Eve Safe"}
                  </span>
                  {sprayWindowOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#475569]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#475569]" />
                  )}
                </span>
              </button>

              {sprayWindowOpen && (
                <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 pt-1 border-t border-[#E5E7EB]">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mt-2">
                {dayWindowSlots.map((slot) => {
                  const badgeStyle = (st) =>
                    st === "recommended"
                      ? {
                          cls: "bg-[#DFF2DB]/75 text-[#0F5E2E] border-[#2E8B57]/30",
                          Icon: CheckCircle2,
                        }
                      : st === "caution"
                      ? {
                          cls: "bg-[#FFF7EB] text-[#92400E] border-[#FEC84B]/80",
                          Icon: AlertTriangle,
                        }
                      : {
                          cls: "bg-[#FEF2F2] text-[#E8503E] border-[#E8503E]/35",
                          Icon: XCircle,
                        };
                  const irr = badgeStyle(slot.irrigation.status);
                  const spr = badgeStyle(slot.spraying.status);
                  const IrrIcon = irr.Icon;
                  const SprIcon = spr.Icon;

                  return (
                    <div
                      key={slot.id}
                      className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold text-[#0F2E1A]">
                          {slot.title}
                        </span>
                        <span className="text-xs font-semibold text-[#475569]">
                          {slot.time}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs font-bold">
                        <div
                          className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${irr.cls}`}
                        >
                          <span className="font-devanagari whitespace-nowrap">सिंचाई · Irrigation</span>
                          <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                            <IrrIcon className="w-3.5 h-3.5" />
                            <span>{slot.irrigation.label}</span>
                          </span>
                        </div>

                        <div
                          className={`px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${spr.cls}`}
                        >
                          <span className="font-devanagari whitespace-nowrap">छिड़काव · Spraying</span>
                          <span className="inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
                            <SprIcon className="w-3.5 h-3.5" />
                            <span>{slot.spraying.label}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: WEATHER & ALERTS */}
        {activeTab === "weather" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-sm space-y-4">
              <h2 className="text-lg font-extrabold text-[#0F2E1A]">
                Microclimate Forecast · {activePlot.village}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3.5">
                  <span className="text-xs text-[#475569] flex items-center gap-1">
                    <Thermometer className="w-3.5 h-3.5 text-[#2E8B57]" /> Min Temperature
                  </span>
                  <p className="text-xl font-extrabold text-[#0F2E1A] mt-1">
                    {ev.adjusted_t_min ?? 3.0}°C
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3.5">
                  <span className="text-xs text-[#475569] flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-[#2E8B57]" /> Dew Point &amp; Humidity
                  </span>
                  <p className="text-xl font-extrabold text-[#0F2E1A] mt-1">
                    {ev.dew_point ?? 1.6}°C · {ev.relative_humidity_pct ?? 88}%
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3.5">
                  <span className="text-xs text-[#475569] flex items-center gap-1">
                    <Wind className="w-3.5 h-3.5 text-[#2E8B57]" /> Wind &amp; Cloud
                  </span>
                  <p className="text-xl font-extrabold text-[#0F2E1A] mt-1">
                    {ev.wind_speed_kmh ?? 2.5} km/h · {ev.cloud_cover_pct ?? 15}%
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] p-3.5">
                  <span className="text-xs text-[#475569] flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#2E8B57]" /> Expected Impact
                  </span>
                  <p className="text-xl font-extrabold text-[#0F2E1A] mt-1">
                    {ev.time_to_impact_hour || "Normal Night"}
                  </p>
                </div>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-sm space-y-3">
              <div className="flex items-center gap-2 text-base font-extrabold text-[#0F2E1A]">
                <MessageSquare className="w-5 h-5 text-[#2E8B57]" />
                <span>4:00 PM SMS Alert Preview</span>
              </div>
              <div className="rounded-xl bg-[#DFF2DB] p-4 text-sm font-devanagari text-[#0F2E1A] leading-relaxed space-y-1.5">
                {(advisoryBundle?.sms?.primary_sms || "")
                  .split("\n")
                  .map((line, idx) => {
                    const urlMatch = line.match(/(?:https?:\/\/|fasalkavach\.in\/a\/)\S+/);
                    if (!urlMatch) return <p key={idx}>{line}</p>;
                    const prefix = line.slice(0, urlMatch.index).trim();
                    return (
                      <p key={idx} className="flex flex-wrap items-center gap-1.5">
                        {prefix && <span>{prefix}</span>}
                        <button
                          type="button"
                          onClick={() => handleToggleVoice("sms-advisory")}
                          className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg border text-xs font-bold transition ${
                            smsPlaying
                              ? "bg-[#FEF2F2] border-[#DC2626]/30 text-[#DC2626]"
                              : "bg-white border-[#2E8B57]/25 text-[#2E8B57] hover:bg-[#DFF2DB]"
                          }`}
                        >
                          {smsPlaying ? (
                            <Square className="w-3.5 h-3.5" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>{smsPlaying ? "Stop / रोकें" : "Listen · सुनें"}</span>
                        </button>
                      </p>
                    );
                  })}
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: CROP ADVISORY (Voice-First Multi-Turn Fasal Salah Chatbot) */}
        {activeTab === "advisory" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 min-w-0">
              <FasalSalahChat
                activePlot={activePlot}
                evaluation={ev}
                dialect={dialect}
              />
            </div>

            <section className="hidden lg:block lg:col-span-4 bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-sm space-y-4">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#0F2E1A]">
                  Leaf Health Check
                </h3>
                <p className="text-sm text-[#475569] font-devanagari mt-1">
                  पत्ती पर धब्बे या पाले के लक्षण दिखें तो फोटो अपलोड करके तुरंत सलाह पाएं।
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenLeafTriage}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#FFF7EB] hover:bg-[#DFF2DB]/70 border border-[#FEC84B]/70 text-sm font-bold text-[#0F5E2E] inline-flex items-center justify-center gap-2 transition"
              >
                <Camera className="w-4 h-4" />
                Scan Leaf Photo
              </button>

              <div className="pt-3 border-t border-[#E5E7EB] space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#2E8B57]">
                  Tonight&apos;s Plot Context
                </p>
                <div className="rounded-xl bg-[#FFF7EB] border border-[#FEC84B]/45 p-3 space-y-1.5 text-xs">
                  <p className="font-bold text-[#0F2E1A]">
                    {status.label} ({status.labelHi}) · {ev.adjusted_t_min ?? 3.5}°C min
                  </p>
                  <p className="font-devanagari text-[#475569] leading-relaxed">
                    {advisoryBundle?.advisory?.display_text}
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: MORNING CHECK */}
        {activeTab === "verify" && (
          <div className="max-w-2xl mx-auto">
            <MorningCheckContent
              plots={plots}
              clusterOffsets={clusterOffsets}
              farmerPhone={cleanPhone}
              selectedPlotId={activePlot.plot_id}
              onFeedbackRecorded={onFeedbackRecorded}
            />
          </div>
        )}

        {/* TAB 5: PROFILE & SETTINGS */}
        {activeTab === "profile" && (
          <div className="max-w-xl mx-auto bg-white rounded-2xl border border-[#E5E7EB] p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-4">
              <div>
                <h2 className="text-lg font-extrabold text-[#0F2E1A]">
                  {accountMeta?.full_name || activePlot.farmer_name}
                </h2>
                <p className="text-sm text-[#475569]">
                  {formatDisplayPhone(cleanPhone)} · {activePlot.village}, {activePlot.district}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#DFF2DB] text-xs font-bold text-[#2E8B57]">
                {accessType === "individual"
                  ? "Individual"
                  : accessType === "individual_multi_plot"
                  ? "Multi-Plot"
                  : "Community"}
              </span>
            </div>

            <div>
              <label className="block text-sm font-bold text-[#0F2E1A] mb-2">
                Preferred Voice &amp; SMS Dialect
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: "hindi", label: "Hindi" },
                  { id: "bhojpuri", label: "Bhojpuri" },
                  { id: "maithili", label: "Maithili" },
                  { id: "english", label: "English" },
                ].map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onUpdatePlotDialect(activePlot.plot_id, d.id)}
                    className={`min-h-[48px] rounded-xl border text-sm font-bold transition ${
                      dialect === d.id
                        ? "bg-[#DFF2DB] border-[#2E8B57] text-[#0F5E2E]"
                        : "bg-white border-[#E5E7EB] text-[#475569]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingPlot(activePlot)}
                  className="min-h-[46px] rounded-xl bg-white hover:bg-[#DFF2DB]/60 border border-[#2E8B57]/35 text-sm font-bold text-[#0F5E2E] inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Pencil className="w-4 h-4" />
                  Edit Plot
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPlot(activePlot)}
                  className="min-h-[46px] rounded-xl bg-[#FEF2F2] hover:bg-red-100 border border-red-200 text-sm font-bold text-[#DC2626] inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Plot
                </button>
              </div>

              <button
                type="button"
                onClick={onAddMorePlots}
                className="w-full min-h-[48px] rounded-xl bg-[#DFF2DB] hover:bg-[#DFF2DB] border border-[#2E8B57]/25 text-sm font-bold text-[#2E8B57] inline-flex items-center justify-center gap-2 transition"
              >
                <PlusCircle className="w-4 h-4" />
                Add Another Plot
              </button>

              <button
                type="button"
                onClick={() => {
                  stopAdvisoryAudio();
                  onLogout();
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#FEF2F2] hover:bg-red-100 text-sm font-bold text-[#DC2626] inline-flex items-center justify-center gap-2 transition"
              >
                <LogOut className="w-4 h-4" />
                Log out &amp; Switch Account
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Mobile 5-Item Bottom Navigation Bar */}
      <nav
        aria-label="Farmer Bottom Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5E7EB] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleChangeTab(tab.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
                  active ? "text-[#0F5E2E]" : "text-[#475569]"
                }`}
              >
                <Icon className={`w-5 h-5 shrink-0 ${active ? "stroke-[2.4]" : ""}`} />
                <span className="truncate max-w-full px-0.5 leading-none">
                  {tab.label.split(" ")[0]}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <EditPlotModal
        isOpen={Boolean(editingPlot)}
        plot={editingPlot}
        role="farmer"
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
