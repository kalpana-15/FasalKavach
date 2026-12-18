import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudFog,
  Droplets,
  Home,
  MessageSquare,
  Pencil,
  Phone,
  Play,
  PlusCircle,
  Share2,
  Sprout,
  Square,
  Thermometer,
  ThermometerSnowflake,
  Volume2,
  Wind,
  X,
} from "lucide-react";
import {
  buildLocalDualAdvisory,
  loadOfflineAdvisoryCache,
  saveOfflineAdvisoryCache,
} from "../../services/api";
import { normalizePhone10 } from "../../utils/routing";
import { speakVoiceText, stopVoicePlayback } from "../../utils/voice";
import FarmerAddPlot from "./FarmerAddPlot";

const STATUS_THEMES = {
  SAFE: {
    statusLabel: "Safe",
    statusHi: "सुरक्षित",
    accentBar: "bg-[#16A34A]",
    gradientBg: "bg-gradient-to-br from-[#F0FDF4] via-white to-white",
    pillBg: "bg-[#F0FDF4] text-[#16A34A]",
    actionBg: "bg-[#F0F5F2]",
    actionText: "text-[#14532D]",
    dotColor: "bg-[#16A34A]",
    guidanceHi: "आज रात मौसम सामान्य है — किसी विशेष सिंचाई की आवश्यकता नहीं",
    icon: CheckCircle2,
  },
  BLIGHT_WATCH: {
    statusLabel: "Blight Watch",
    statusHi: "झुलसा निगरानी",
    accentBar: "bg-[#D97706]",
    gradientBg: "bg-gradient-to-br from-[#FFFBEB] via-white to-white",
    pillBg: "bg-[#FFFBEB] text-[#D97706]",
    actionBg: "bg-[#FFFBEB]",
    actionText: "text-amber-900",
    dotColor: "bg-[#D97706]",
    guidanceHi: "आज यूरिया न डालें और कल सुबह पत्तियों की जांच करें",
    icon: CloudFog,
  },
  CRITICAL_FROST: {
    statusLabel: "Critical Frost",
    statusHi: "गंभीर पाला",
    accentBar: "bg-[#DC2626]",
    gradientBg: "bg-gradient-to-br from-[#FEF2F2] via-white to-white",
    pillBg: "bg-[#FEF2F2] text-[#DC2626]",
    actionBg: "bg-[#FEF2F2]",
    actionText: "text-[#991B1B]",
    dotColor: "bg-[#DC2626]",
    guidanceHi: "फसल बचाने के लिए आज शाम 7 बजे से पहले हल्की सिंचाई करें",
    icon: ThermometerSnowflake,
  },
};

const LISTEN_LABELS = {
  hindi: "Listen in Hindi",
  bhojpuri: "Listen in Bhojpuri",
  maithili: "Listen in Maithili",
  english: "Listen Advisory",
};

const LISTEN_SUBS = {
  hindi: "आवाज़ में सुनें",
  bhojpuri: "भोजपुरी में सुनीं",
  maithili: "मैथिली मे सुनू",
  english: "Play voice note",
};

const CROP_HINDI = {
  Potato: "आलू",
  Mustard: "सरसों",
  Tomato: "टमाटर",
  Peas: "मटर",
};

const WAVE_BARS = [28, 56, 84, 42, 92, 64, 80, 38, 74, 52, 88, 46, 70, 36, 62, 48];

function formatDisplayPhone(ten) {
  const clean = normalizePhone10(ten);
  if (clean.length !== 10) return clean || "";
  return `+91 ${clean.slice(0, 5)} ${clean.slice(5)}`;
}

export default function FarmerMode({
  plots,
  clusterOffsets,
  selectedPlotId,
  onSelectPlot,
  farmerPhone,
  onChangeFarmerPhone,
  onResetFarmerSession,
  activeTab,
  onChangeTab,
  onOpenLeafTriage,
  onPlotCreated,
}) {
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(normalizePhone10(farmerPhone));
  const [entryMode, setEntryMode] = useState("register");
  const [isPlaying, setIsPlaying] = useState(false);
  const [voiceNote, setVoiceNote] = useState("");
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    setPhoneDraft(normalizePhone10(farmerPhone));
  }, [farmerPhone]);

  useEffect(() => {
    return () => stopVoicePlayback();
  }, []);

  const cleanPhone = normalizePhone10(farmerPhone);
  const hasPhoneLoaded = cleanPhone.length === 10;

  const matchingPlots = hasPhoneLoaded
    ? plots.filter((p) => normalizePhone10(p.phone_number) === cleanPhone)
    : [];

  const isSharedPhone = matchingPlots.length > 1;

  // Individual farmer (1 plot) gets strictly that plot; shared phone gets active selected plot
  const activePlot = isSharedPhone
    ? matchingPlots.find((p) => p.plot_id === selectedPlotId) || matchingPlots[0]
    : matchingPlots[0] || null;

  const cachedPayload = activePlot ? loadOfflineAdvisoryCache(activePlot.plot_id) : null;
  const ev = activePlot?.evaluation || cachedPayload?.evaluation || {};
  const riskLevel = ev.risk_level || "SAFE";
  const theme = STATUS_THEMES[riskLevel] || STATUS_THEMES.SAFE;
  const StatusIcon = theme.icon;

  const advisoryBundle = activePlot
    ? buildLocalDualAdvisory(activePlot, ev)
    : cachedPayload?.advisoryBundle || null;

  useEffect(() => {
    if (activePlot?.plot_id && advisoryBundle) {
      saveOfflineAdvisoryCache(activePlot.plot_id, ev, advisoryBundle);
    }
  }, [activePlot?.plot_id, ev.risk_level, ev.adjusted_t_min, activePlot?.dialect]);

  const dialect = (activePlot?.dialect || "hindi").toLowerCase();
  const listenLabel = LISTEN_LABELS[dialect] || LISTEN_LABELS.hindi;
  const listenSub = LISTEN_SUBS[dialect] || LISTEN_SUBS.hindi;
  const voiceScript =
    advisoryBundle?.advisory?.display_text ||
    advisoryBundle?.advisory?.polly_plain_text ||
    "";

  const handleToggleVoice = () => {
    if (isPlaying) {
      stopVoicePlayback();
      setIsPlaying(false);
      setVoiceNote("");
      return;
    }
    setIsPlaying(true);
    speakVoiceText(voiceScript, {
      dialect,
      onStatus: (info) => setVoiceNote(info?.message || ""),
      onEnd: () => {
        setIsPlaying(false);
        setVoiceNote("");
      },
    });
  };

  const handleSavePhone = (e) => {
    e.preventDefault();
    const ten = normalizePhone10(phoneDraft);
    if (ten.length === 10) {
      stopVoicePlayback();
      setIsPlaying(false);
      onChangeFarmerPhone(ten);
      setEditingPhone(false);
      onChangeTab("home");
    }
  };

  const handleSelectQuickPhone = (ten) => {
    stopVoicePlayback();
    setIsPlaying(false);
    setPhoneDraft(ten);
    onChangeFarmerPhone(ten);
    setEditingPhone(false);
    onChangeTab("home");
  };

  const handleCreated = (newPlot, tenPhone) => {
    onPlotCreated(newPlot);
    onChangeFarmerPhone(tenPhone, "add");
    onSelectPlot(newPlot.plot_id);
  };

  const handleViewRiskCard = (plot, tenPhone) => {
    onChangeFarmerPhone(tenPhone, "home");
    onSelectPlot(plot.plot_id);
    onChangeTab("home");
  };

  return (
    <div className="min-h-[calc(100vh-105px)] bg-[#F4F6F5] text-[#1E293B] pb-28 md:pb-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Top Row: Plot Switcher ONLY if 2+ Plots (Shared Phone); Discreet Phone Chip + Desktop Nav */}
        {hasPhoneLoaded && activeTab !== "add" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Multiple Lands / Household Switcher ONLY if 2+ Lands/Plots */}
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {isSharedPhone && (
                <div
                  role="tablist"
                  aria-label="My lands and household plots"
                  className="flex items-center gap-2 overflow-x-auto pb-0.5"
                >
                  {matchingPlots.map((p) => {
                    const r = p.evaluation?.risk_level || "SAFE";
                    const dot = STATUS_THEMES[r]?.dotColor || "bg-[#16A34A]";
                    const selected = p.plot_id === activePlot?.plot_id;
                    const firstName = (p.farmer_name || "").split(" ")[0];
                    const pillLabel = p.land_name ? `${p.land_name}` : firstName;
                    return (
                      <button
                        key={p.plot_id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => {
                          stopVoicePlayback();
                          setIsPlaying(false);
                          onSelectPlot(p.plot_id);
                        }}
                        className={`shrink-0 min-h-[48px] px-4 rounded-2xl text-sm sm:text-base font-bold inline-flex items-center gap-2.5 transition ${
                          selected
                            ? "bg-white text-[#14532D] shadow-[0_4px_14px_-4px_rgba(20,83,45,0.18)] ring-2 ring-[#14532D]/20"
                            : "bg-[#E7EFEA] text-[#1E293B]/75 hover:bg-white/80 hover:text-[#14532D]"
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dot}`} />
                        <span>
                          {pillLabel} · {p.crop_type}
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => onChangeTab("add")}
                    className="shrink-0 min-h-[48px] px-3.5 rounded-2xl bg-[#F0F5F2] hover:bg-white text-[#14532D] text-sm font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Add Land</span>
                  </button>
                </div>
              )}
            </div>

            {/* Right side: Desktop quick nav + Discreet editable phone chip */}
            <div className="flex flex-wrap items-center gap-2.5 ml-auto">
              <div className="hidden md:inline-flex items-center bg-[#E7EFEA] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => onChangeTab("home")}
                  className={`min-h-[40px] px-3.5 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 transition ${
                    activeTab === "home"
                      ? "bg-white text-[#14532D] shadow-sm"
                      : "text-[#1E293B]/75 hover:text-[#14532D]"
                  }`}
                >
                  <Home className="w-4 h-4" />
                  Home
                </button>
                <button
                  type="button"
                  onClick={onOpenLeafTriage}
                  className="min-h-[40px] px-3.5 rounded-xl text-sm font-bold text-[#1E293B]/75 hover:text-[#14532D] inline-flex items-center gap-1.5 transition"
                >
                  <Camera className="w-4 h-4" />
                  Scan Leaf
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTab("add")}
                  className={`min-h-[40px] px-3.5 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 transition ${
                    activeTab === "add"
                      ? "bg-white text-[#14532D] shadow-sm"
                      : "text-[#1E293B]/75 hover:text-[#14532D]"
                  }`}
                >
                  <PlusCircle className="w-4 h-4" />
                  Add Land
                </button>
              </div>

              {editingPhone ? (
                <form
                  onSubmit={handleSavePhone}
                  className="inline-flex items-center gap-1.5 bg-white rounded-2xl px-2.5 py-1 shadow-sm"
                >
                  <Phone className="w-4 h-4 text-[#166534] shrink-0" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    autoFocus
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(normalizePhone10(e.target.value))}
                    placeholder="10-digit mobile"
                    className="w-32 min-h-[40px] bg-transparent text-sm font-bold text-[#1E293B] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#14532D] text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Lookup
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPhone(false);
                      onChangeTab("add");
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#F0F5F2] text-[#14532D] text-xs font-bold"
                  >
                    Register
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneDraft(cleanPhone);
                      setEditingPhone(false);
                    }}
                    aria-label="Cancel phone edit"
                    className="min-w-[36px] min-h-[36px] rounded-xl text-slate-500 hover:bg-[#F0F5F2] inline-flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingPhone(true)}
                  className="min-h-[44px] px-3.5 rounded-full bg-white/85 hover:bg-white text-sm font-semibold text-[#1E293B] shadow-sm inline-flex items-center gap-2 transition"
                >
                  <Phone className="w-3.5 h-3.5 text-[#166534]" />
                  <span>{formatDisplayPhone(cleanPhone)}</span>
                  <span className="text-xs font-bold text-[#166534] inline-flex items-center gap-1">
                    <Pencil className="w-3 h-3" />
                    Edit
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Step 1: Register & Add New Plot View (/register or Add Plot tab) */}
        {activeTab === "add" ? (
          <div className="max-w-5xl mx-auto">
            <FarmerAddPlot
              initialPhone={cleanPhone}
              initialFarmerName={activePlot?.farmer_name || ""}
              allPlots={plots}
              clusterOffsets={clusterOffsets}
              onPlotCreated={handleCreated}
              onViewRiskCard={handleViewRiskCard}
              onBackToHome={() => onChangeTab("home")}
            />
          </div>
        ) : !hasPhoneLoaded ? (
          /* Fresh Farmer Entry: Onboarding immediately visible + 1-tap Returning Phone Lookup */
          <div className="max-w-5xl mx-auto space-y-5">
            <div className="flex justify-center">
              <div className="inline-flex items-center bg-[#E7EFEA] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => setEntryMode("register")}
                  className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2 transition font-devanagari ${
                    entryMode === "register"
                      ? "bg-white text-[#14532D] shadow-sm"
                      : "text-[#1E293B]/75 hover:text-[#14532D]"
                  }`}
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>New Farmer · नया खेत जोड़ें</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode("lookup")}
                  className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2 transition font-devanagari ${
                    entryMode === "lookup"
                      ? "bg-white text-[#14532D] shadow-sm"
                      : "text-[#1E293B]/75 hover:text-[#14532D]"
                  }`}
                >
                  <Phone className="w-4 h-4" />
                  <span>Already Registered · मेरा खेत</span>
                </button>
              </div>
            </div>

            {entryMode === "register" ? (
              <FarmerAddPlot
                initialPhone={cleanPhone}
                allPlots={plots}
                clusterOffsets={clusterOffsets}
                onPlotCreated={handleCreated}
                onViewRiskCard={handleViewRiskCard}
                onBackToHome={() => setEntryMode("lookup")}
              />
            ) : (
              <div className="max-w-md mx-auto pt-2">
                <section className="bg-white rounded-3xl p-6 sm:p-7 shadow-[0_10px_35px_-10px_rgba(20,83,45,0.14)] space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#F0F5F2] text-[#14532D] flex items-center justify-center shrink-0">
                      <Sprout className="w-6 h-6" />
                    </div>
                    <div>
                      <h1 className="text-xl font-extrabold text-[#1E293B]">
                        Check Your Crop Forecast
                      </h1>
                      <p className="text-sm font-medium text-slate-600 font-devanagari">
                        अपना 10 अंकों का मोबाइल नंबर दर्ज करें
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSavePhone} className="space-y-3.5">
                    <div className="flex items-center rounded-2xl bg-[#F0F5F2] px-4 focus-within:ring-2 focus-within:ring-[#166534]">
                      <span className="text-base font-bold text-slate-500 pr-2.5 border-r border-slate-300">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        required
                        value={phoneDraft}
                        onChange={(e) => setPhoneDraft(normalizePhone10(e.target.value))}
                        placeholder="Enter 10-digit mobile"
                        className="w-full min-h-[54px] bg-transparent pl-3 text-lg font-bold tracking-wide text-[#1E293B] placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={normalizePhone10(phoneDraft).length !== 10}
                      className="w-full min-h-[54px] rounded-2xl bg-[#14532D] hover:bg-[#166534] text-white text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-50"
                    >
                      <span>View My Plot</span>
                      <ArrowRight className="w-5 h-5" />
                    </button>
                  </form>
                </section>
              </div>
            )}
          </div>
        ) : activePlot ? (
          /* Step 3: Plot Risk Card (Individual = ONLY individual card & actions; Shared = switcher + card) */
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Left Primary Column */}
            <div className="md:col-span-7 space-y-4">
              {/* ONE Cohesive Rich Hero Alert Card */}
              <section
                className={`rounded-3xl ${theme.gradientBg} shadow-[0_10px_35px_-10px_rgba(20,83,45,0.14)] overflow-hidden`}
              >
                <div className={`h-1.5 w-full ${theme.accentBar}`} />

                <div className="p-5 sm:p-6 space-y-5">
                  {/* Status Pill + Farmer, Crop & Location */}
                  <div className="space-y-3">
                    <span
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-extrabold ${theme.pillBg}`}
                    >
                      <StatusIcon className="w-4 h-4 shrink-0" />
                      <span>{theme.statusLabel}</span>
                      <span className="font-devanagari opacity-90">
                        · {theme.statusHi}
                      </span>
                    </span>

                    <div>
                      <h1 className="text-2xl sm:text-[26px] font-extrabold text-[#1E293B] leading-tight">
                        {activePlot.farmer_name}
                        {activePlot.land_name ? ` · ${activePlot.land_name}` : ""} ·{" "}
                        {activePlot.crop_type}
                        <span className="ml-2 text-lg font-bold text-slate-500 font-devanagari">
                          ({CROP_HINDI[activePlot.crop_type] || activePlot.crop_type})
                        </span>
                      </h1>
                      <p className="text-base font-medium text-slate-600 mt-1">
                        {activePlot.village}, {activePlot.district} ·{" "}
                        {activePlot.area_value} {activePlot.area_unit}
                      </p>
                    </div>
                  </div>

                  {/* Safe Irrigation / Spray Window integrated inside Hero */}
                  <div
                    className={`rounded-2xl ${theme.actionBg} p-4 flex items-start gap-3.5`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-white/90 flex items-center justify-center shrink-0 shadow-sm">
                      <Clock className={`w-5 h-5 ${theme.actionText}`} />
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-base sm:text-lg font-extrabold leading-snug ${theme.actionText}`}
                      >
                        {ev.safe_window?.action_window || "Safe window: 4:30 PM – 6:30 PM"}
                      </p>
                      <p className="text-base font-medium text-[#1E293B]/85 font-devanagari mt-0.5">
                        {theme.guidanceHi}
                      </p>
                    </div>
                  </div>

                  {/* Tap: Play Regional Voice Note (Hindi / Bhojpuri / Maithili) */}
                  <div className="rounded-2xl bg-[#F0F5F2] p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className={`min-h-[52px] px-5 rounded-xl text-base font-extrabold text-white inline-flex items-center justify-center gap-2.5 shadow-sm transition shrink-0 ${
                        isPlaying
                          ? "bg-[#DC2626] hover:bg-red-700"
                          : "bg-[#14532D] hover:bg-[#166534]"
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="w-5 h-5 shrink-0" />
                      ) : (
                        <Play className="w-5 h-5 shrink-0" />
                      )}
                      <span>{isPlaying ? "Stop Voice" : listenLabel}</span>
                      {!isPlaying && (
                        <span className="text-xs font-semibold text-emerald-100 font-devanagari">
                          · {listenSub}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-2.5 flex-1 px-2">
                      <Volume2
                        className={`w-5 h-5 shrink-0 ${
                          isPlaying ? "text-[#16A34A]" : "text-[#166534]/70"
                        }`}
                      />
                      <div className="flex-1 flex items-center justify-between gap-1 h-8">
                        {WAVE_BARS.map((h, i) => (
                          <span
                            key={i}
                            style={{
                              height: isPlaying
                                ? `${Math.max(24, (h + i * 11) % 96)}%`
                                : `${Math.round(h * 0.42)}%`,
                            }}
                            className={`w-1.5 rounded-full transition-all duration-300 ${
                              isPlaying
                                ? "bg-[#16A34A] animate-pulse"
                                : "bg-[#14532D]/25"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  {voiceNote && (
                    <p className="text-xs font-medium text-slate-600 px-1">
                      {voiceNote}
                    </p>
                  )}
                </div>
              </section>

              {/* Secondary Actions: 1-Tap WhatsApp Broadcast + Weather Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={advisoryBundle?.sms?.whatsapp_broadcast_url}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full min-h-[50px] px-5 rounded-2xl bg-[#166534] hover:bg-[#14532D] text-white text-base font-bold inline-flex items-center justify-center gap-2.5 shadow-sm transition"
                >
                  <Share2 className="w-5 h-5 shrink-0" />
                  <span>Share Alert on WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() => setShowDetails((v) => !v)}
                  className="min-h-[50px] px-5 rounded-2xl bg-white hover:bg-[#F0F5F2] text-[#1E293B] text-base font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
                >
                  <span>Weather Details</span>
                  {showDetails ? (
                    <ChevronUp className="w-5 h-5 text-[#166534]" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-[#166534]" />
                  )}
                </button>
              </div>

              {showDetails && (
                <section className="rounded-3xl bg-white p-5 shadow-sm space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Adj Min Temp</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.adjusted_t_min ?? 3.0}°C
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Dew Point (ΔT)</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.dew_point ?? 1.6}°C ({ev.dew_point_depression ?? 1.3}°)
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Humidity</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.relative_humidity_pct ?? 88}%
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Wind Speed</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.wind_speed_kmh ?? 2.5} km/h
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Cloud / Rain</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.cloud_cover_pct ?? 15}% · {ev.precipitation_mm ?? 0} mm
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#F0F5F2] p-3">
                      <p className="text-xs font-semibold text-slate-600">Impact Hour</p>
                      <p className="text-lg font-extrabold text-[#1E293B] mt-0.5">
                        {ev.time_to_impact_hour || "Normal"}
                      </p>
                    </div>
                  </div>
                  <p className="text-base leading-relaxed text-[#1E293B] font-devanagari bg-[#F0F5F2] rounded-2xl p-4">
                    {advisoryBundle?.advisory?.display_text}
                  </p>
                </section>
              )}
            </div>

            {/* Right Companion Column on Desktop (>=768px) — Strictly for the currently selected individual plot */}
            <aside className="hidden md:block md:col-span-5 space-y-4">
              <div className="rounded-3xl bg-white p-5 shadow-[0_6px_24px_-8px_rgba(20,83,45,0.1)] space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-[#1E293B]">
                    Tonight&apos;s Microclimate
                  </h2>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#F0F5F2] text-[#14532D]">
                    {activePlot.village}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-2xl bg-[#F0F5F2] p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Thermometer className="w-3.5 h-3.5 text-[#166534]" />
                      Min Temp
                    </div>
                    <p className="text-lg font-extrabold text-[#1E293B] mt-1">
                      {ev.adjusted_t_min ?? 3.0}°C
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F0F5F2] p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Droplets className="w-3.5 h-3.5 text-[#166534]" />
                      Humidity
                    </div>
                    <p className="text-lg font-extrabold text-[#1E293B] mt-1">
                      {ev.relative_humidity_pct ?? 88}%
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F0F5F2] p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <Wind className="w-3.5 h-3.5 text-[#166534]" />
                      Wind
                    </div>
                    <p className="text-lg font-extrabold text-[#1E293B] mt-1">
                      {ev.wind_speed_kmh ?? 2.5} km/h
                    </p>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-[#1E293B]/85 font-devanagari bg-[#F0F5F2] rounded-2xl p-3.5">
                  {advisoryBundle?.advisory?.display_text}
                </p>
              </div>

              <div className="rounded-3xl bg-white p-5 shadow-[0_6px_24px_-8px_rgba(20,83,45,0.1)] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#1E293B]">
                    <MessageSquare className="w-4 h-4 text-[#166534]" />
                    <span>SMS Alert Preview</span>
                  </div>
                  <span className="text-xs font-semibold text-slate-500 font-devanagari">
                    फसलकवच SMS
                  </span>
                </div>

                <div className="rounded-2xl bg-[#F0F5F2] p-3.5 text-sm font-devanagari text-[#1E293B] leading-relaxed space-y-1.5">
                  {(advisoryBundle?.sms?.primary_sms || "")
                    .split("\n")
                    .map((line, idx) => {
                      const urlMatch = line.match(/(?:https?:\/\/|fasalkavach\.in\/a\/)\S+/);
                      if (!urlMatch) {
                        return <p key={idx}>{line}</p>;
                      }
                      const prefix = line.slice(0, urlMatch.index).trim();
                      const shortLabel =
                        advisoryBundle?.audio?.short_audio_label ||
                        `fasalkavach.in/a/${activePlot?.plot_id}`;
                      return (
                        <p key={idx} className="flex flex-wrap items-center gap-1.5">
                          {prefix && <span>{prefix}</span>}
                          <a
                            href={advisoryBundle?.audio?.audio_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => {
                              e.preventDefault();
                              handleToggleVoice();
                            }}
                            title={advisoryBundle?.audio?.audio_url}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white text-[#14532D] font-sans text-xs font-bold underline decoration-[#166534]/40 hover:bg-[#E2EDE6] transition"
                          >
                            <Volume2 className="w-3.5 h-3.5 shrink-0" />
                            {shortLabel}
                          </a>
                        </p>
                      );
                    })}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={onOpenLeafTriage}
                    className="min-h-[48px] px-3 rounded-2xl bg-[#F0F5F2] hover:bg-[#E2EDE6] text-[#14532D] text-sm font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    Scan Leaf
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab("add")}
                    className="min-h-[48px] px-3 rounded-2xl bg-[#F0F5F2] hover:bg-[#E2EDE6] text-[#14532D] text-sm font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    Add More Lands
                  </button>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* Loaded phone has 0 plots yet */
          <section className="max-w-md mx-auto bg-white rounded-3xl p-7 text-center shadow-[0_8px_30px_-8px_rgba(20,83,45,0.12)] space-y-4">
            <p className="text-xl font-extrabold text-[#1E293B]">
              No Plot Linked to {formatDisplayPhone(cleanPhone)}
            </p>
            <p className="text-base text-slate-600 font-devanagari">
              इस नंबर पर अभी कोई खेत दर्ज नहीं है।
            </p>
            <button
              type="button"
              onClick={() => onChangeTab("add")}
              className="w-full min-h-[52px] rounded-2xl bg-[#14532D] hover:bg-[#166534] text-white text-base font-extrabold inline-flex items-center justify-center gap-2 transition"
            >
              <PlusCircle className="w-5 h-5" />
              Add New Plot
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeFarmerPhone("");
                setPhoneDraft("");
              }}
              className="w-full min-h-[44px] rounded-2xl bg-[#F0F5F2] text-[#1E293B] text-sm font-bold transition"
            >
              Use Another Phone Number
            </button>
          </section>
        )}
      </div>

      {/* Floating Frosted Bottom Navigation Bar (Mobile < 768px) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-3 pb-safe pointer-events-none">
        <nav
          aria-label="Farmer Navigation"
          className="pointer-events-auto max-w-md mx-auto bg-white/90 backdrop-blur-md rounded-2xl shadow-[0_8px_30px_rgba(20,83,45,0.14)] border border-[#14532D]/10 grid grid-cols-3 h-16 px-1.5"
        >
          <button
            type="button"
            onClick={() => onChangeTab("home")}
            className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center transition ${
              activeTab === "home"
                ? "text-[#14532D] bg-[#F0F5F2]"
                : "text-slate-600 hover:text-[#14532D]"
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-xs font-extrabold leading-tight mt-0.5">Home</span>
            <span className="text-[10px] font-semibold font-devanagari opacity-80 leading-none">
              मेरा खेत
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenLeafTriage}
            className="min-h-[48px] rounded-xl flex flex-col items-center justify-center text-slate-600 hover:text-[#14532D] hover:bg-[#F0F5F2] transition"
          >
            <Camera className="w-5 h-5" />
            <span className="text-xs font-extrabold leading-tight mt-0.5">Scan Leaf</span>
            <span className="text-[10px] font-semibold font-devanagari opacity-80 leading-none">
              पत्ता जांच
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab("add")}
            className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center transition ${
              activeTab === "add"
                ? "text-[#14532D] bg-[#F0F5F2]"
                : "text-slate-600 hover:text-[#14532D]"
            }`}
          >
            <PlusCircle className="w-5 h-5" />
            <span className="text-xs font-extrabold leading-tight mt-0.5">Add Land</span>
            <span className="text-[10px] font-semibold font-devanagari opacity-80 leading-none">
              ज़मीन जोड़ें
            </span>
          </button>
        </nav>
      </div>
    </div>
  );
}
