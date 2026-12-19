import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Play,
  Square,
  Sliders,
  Volume2,
  MessageSquare,
  Share2,
  Users,
  Sparkles,
  Zap,
  CheckCircle2,
} from "lucide-react";
import { runRiskEvaluation } from "../services/api";
import {
  playAdvisoryAudio,
  stopAdvisoryAudio,
  subscribeAudioPlayer,
} from "../utils/audioPlayer";

const PRESETS = [
  {
    label: "Clear Frost Night",
    tone: "frost",
    temp: 2.5,
    rh: 88,
    wind: 2.2,
    cloud: 10,
    forceBlight: false,
  },
  {
    label: "Dense Fog Blight",
    tone: "blight",
    temp: 10.0,
    rh: 94,
    wind: 3.5,
    cloud: 82,
    forceBlight: false,
  },
  {
    label: "Frost + Morning Fog",
    tone: "frost",
    temp: 3.0,
    rh: 93,
    wind: 2.0,
    cloud: 12,
    forceBlight: true,
  },
  {
    label: "Normal Night",
    tone: "safe",
    temp: 8.5,
    rh: 72,
    wind: 8.0,
    cloud: 30,
    forceBlight: false,
  },
];

const SIM_RISK_THEME = {
  CRITICAL_FROST: {
    cardBorder: "border-[#F87171]/35",
    panelBorder: "border-[#F87171]/30",
    headerText: "text-[#FCA5A5]",
    iconColor: "text-[#F87171]",
    barActive: "bg-[#F87171]",
    barPulse: "bg-[#F87171]/55 animate-pulse",
    playBtn: "bg-[#F87171] hover:bg-[#EF4444] text-[#1A0505]",
    stopBtn: "bg-[#F87171]/20 text-[#FCA5A5] border border-[#F87171]/40",
    badge: "bg-[#F87171]/15 text-[#FCA5A5]",
    label: "Critical Frost",
  },
  BLIGHT_WATCH: {
    cardBorder: "border-[#FBBF24]/35",
    panelBorder: "border-[#FBBF24]/30",
    headerText: "text-[#FDE68A]",
    iconColor: "text-[#FBBF24]",
    barActive: "bg-[#FBBF24]",
    barPulse: "bg-[#FBBF24]/55 animate-pulse",
    playBtn: "bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1202]",
    stopBtn: "bg-[#FBBF24]/20 text-[#FDE68A] border border-[#FBBF24]/40",
    badge: "bg-[#FBBF24]/15 text-[#FDE68A]",
    label: "Blight Watch",
  },
  SAFE: {
    cardBorder: "border-[#1E242B]",
    panelBorder: "border-[#10B981]/25",
    headerText: "text-[#6EE7B7]",
    iconColor: "text-[#34D399]",
    barActive: "bg-[#34D399]",
    barPulse: "bg-[#34D399]/60 animate-pulse",
    playBtn: "bg-[#10B981] hover:bg-[#059669] text-[#052E16]",
    stopBtn: "bg-[#F87171]/20 text-[#FCA5A5] border border-[#F87171]/40",
    badge: "bg-[#34D399]/15 text-[#6EE7B7]",
    label: "Safe",
  },
};

const WAVE_BARS = [24, 48, 72, 38, 86, 60, 92, 44, 78, 56, 88, 34, 70, 50, 82, 40, 66, 30, 54, 76, 42, 64, 36, 52];

function clampSlider(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export default function WeatherSimulator({
  selectedPlot,
  allPlots,
  clusterOffsets,
  onEvaluationComplete,
}) {
  const [tempC, setTempC] = useState(2.5);
  const [rhPct, setRhPct] = useState(88);
  const [windKmh, setWindKmh] = useState(2.2);
  const [cloudPct, setCloudPct] = useState(12);
  const [forceBlightCo, setForceBlightCo] = useState(false);
  const [hasManualOverride, setHasManualOverride] = useState(false);
  const [simDialect, setSimDialect] = useState(selectedPlot?.dialect || "hindi");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState(null);
  const [smsLang, setSmsLang] = useState("hi");
  const [scriptOpen, setScriptOpen] = useState(false);
  const [smsCopied, setSmsCopied] = useState(false);
  const [safeSending, setSafeSending] = useState(false);
  const [safeManualSent, setSafeManualSent] = useState(false);
  const [audioState, setAudioState] = useState({
    activeId: null,
    isPlaying: false,
    mode: "idle",
    progress: 0,
    message: "",
  });

  useEffect(() => subscribeAudioPlayer(setAudioState), []);

  useEffect(() => {
    const ev = selectedPlot?.evaluation || {};
    if (selectedPlot?.dialect) {
      setSimDialect(selectedPlot.dialect);
    }
    setTempC(clampSlider(ev.raw_t_min ?? ev.adjusted_t_min, 2, 14, 2.5));
    setRhPct(Math.round(clampSlider(ev.relative_humidity_pct, 60, 95, 88)));
    setWindKmh(clampSlider(ev.wind_speed_kmh, 2, 14, 2.2));
    setCloudPct(clampSlider(ev.cloud_cover_pct, 0, 100, 12));
    setForceBlightCo(Boolean(ev.blight_co_risk));
    setHasManualOverride(false);
    setResult(null);
    setSafeManualSent(false);
    stopAdvisoryAudio();
  }, [selectedPlot?.plot_id]);

  useEffect(() => () => stopAdvisoryAudio(), []);

  const isPlaying = audioState.isPlaying && audioState.activeId === "simulator-advisory";

  const stopPlayback = () => {
    stopAdvisoryAudio();
  };

  const playVoiceAdvisory = (textToSpeak, audioUrl = "") => {
    playAdvisoryAudio({
      id: "simulator-advisory",
      audioUrl,
      text: textToSpeak,
      dialect: simDialect,
    });
  };

  const applyPreset = (p) => {
    setTempC(p.temp);
    setRhPct(p.rh);
    setWindKmh(p.wind);
    setCloudPct(p.cloud);
    setForceBlightCo(p.forceBlight);
    setHasManualOverride(true);
  };

  const handleRunEvaluation = async ({ silentSafe = true } = {}) => {
    if (!selectedPlot) return;
    stopPlayback();
    if (silentSafe) {
      setEvaluating(true);
      setSafeManualSent(false);
    } else {
      setSafeSending(true);
    }

    const clusterDelta =
      clusterOffsets.find((c) => c.cluster_id === selectedPlot.cluster_id)?.delta_local ?? 0;

    const plotWithDialect = { ...selectedPlot, dialect: simDialect };
    const simResult = await runRiskEvaluation({
      plot: plotWithDialect,
      deltaLocal: clusterDelta,
      simulatorOverride: {
        temp_c: tempC,
        rh_pct: rhPct,
        wind_kmh: windKmh,
        cloud_cover_pct: cloudPct,
        force_blight_co_risk: forceBlightCo,
      },
      allPlots,
      clusterOffsets,
      silentSafe,
      previousRiskLevel: selectedPlot?.evaluation?.risk_level,
    });

    setResult(simResult);
    onEvaluationComplete(selectedPlot.plot_id, simResult.evaluation, simDialect);
    setEvaluating(false);
    setSafeSending(false);
    if (!silentSafe) setSafeManualSent(true);
  };

  const advisory = result?.advisory_dispatch?.advisory;
  const audioMeta = result?.advisory_dispatch?.audio;
  const smsMeta = result?.advisory_dispatch?.sms;
  const householdDigest = result?.household_digest;
  const evalRisk = result?.evaluation?.risk_level;
  const computedFromSliders =
    tempC <= 4.5 && windKmh <= 5
      ? "CRITICAL_FROST"
      : rhPct >= 90 || forceBlightCo
      ? "BLIGHT_WATCH"
      : "SAFE";
  const livePredictedRisk =
    evalRisk ||
    (hasManualOverride
      ? computedFromSliders
      : selectedPlot?.evaluation?.risk_level || computedFromSliders);
  const riskTheme = SIM_RISK_THEME[livePredictedRisk] || SIM_RISK_THEME.SAFE;

  const tempColor =
    tempC <= 4.5
      ? { text: "text-[#F87171]", accent: "accent-[#F87171]" }
      : tempC <= 6.5
      ? { text: "text-[#FBBF24]", accent: "accent-[#FBBF24]" }
      : { text: "text-[#34D399]", accent: "accent-[#34D399]" };

  const rhColor =
    rhPct >= 90
      ? { text: "text-[#FBBF24]", accent: "accent-[#FBBF24]" }
      : rhPct >= 82
      ? { text: "text-[#7DD3FC]", accent: "accent-[#38BDF8]" }
      : { text: "text-[#34D399]", accent: "accent-[#34D399]" };

  const windColor =
    windKmh <= 3.5 && tempC <= 5.5
      ? { text: "text-[#F87171]", accent: "accent-[#F87171]" }
      : windKmh <= 5
      ? { text: "text-[#FBBF24]", accent: "accent-[#FBBF24]" }
      : { text: "text-[#34D399]", accent: "accent-[#34D399]" };

  return (
    <div className={`bg-[#101318] border ${riskTheme.cardBorder} rounded-2xl p-5 sm:p-7 space-y-6 transition-colors`}>
      {/* Title & Presets */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2.5">
            <Sliders className={`w-4 h-4 ${riskTheme.iconColor}`} />
            <span>Tonight&rsquo;s Weather Simulator</span>
            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${riskTheme.badge}`}>
              {riskTheme.label}
            </span>
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            {selectedPlot?.farmer_name} &middot; {selectedPlot?.crop_type} &middot; {selectedPlot?.village},{" "}
            {selectedPlot?.district}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => {
            const isPresetActive =
              Math.abs(tempC - p.temp) < 0.01 &&
              rhPct === p.rh &&
              Math.abs(windKmh - p.wind) < 0.01 &&
              forceBlightCo === p.forceBlight;
            const activePresetCls =
              p.tone === "frost"
                ? "bg-[#F87171]/15 border-[#F87171]/45 text-[#FCA5A5]"
                : p.tone === "blight"
                ? "bg-[#FBBF24]/15 border-[#FBBF24]/45 text-[#FDE68A]"
                : "bg-[#10B981]/15 border-[#10B981]/45 text-[#6EE7B7]";
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border fk-press ${
                  isPresetActive
                    ? activePresetCls
                    : "bg-[#171B22] hover:bg-[#1F242D] text-[#E4E4E7] border-[#262E37]"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sliders */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-7 bg-[#0B0D11] border border-[#1E242B] rounded-xl p-5">
        <div>
          <div className="flex justify-between text-xs mb-2.5">
            <span className="text-[#D4D4D8] font-medium">Overnight Min Temp</span>
            <span className={`font-bold tabular-nums ${tempColor.text}`}>{tempC.toFixed(1)}°C</span>
          </div>
          <input
            type="range"
            min="2"
            max="14"
            step="0.5"
            value={tempC}
            onChange={(e) => {
              setTempC(parseFloat(e.target.value));
              setHasManualOverride(true);
            }}
            className={`w-full ${tempColor.accent}`}
          />
          <div className="flex justify-between text-[11px] text-[#71717A] mt-1.5">
            <span className="text-[#F87171]/80">2°C Frost</span>
            <span>14°C</span>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-2.5">
            <span className="text-[#D4D4D8] font-medium">Relative Humidity</span>
            <span className={`font-bold tabular-nums ${rhColor.text}`}>{rhPct}%</span>
          </div>
          <input
            type="range"
            min="60"
            max="95"
            step="1"
            value={rhPct}
            onChange={(e) => {
              setRhPct(parseInt(e.target.value, 10));
              setHasManualOverride(true);
            }}
            className={`w-full ${rhColor.accent}`}
          />
          <div className="flex justify-between text-[11px] text-[#71717A] mt-1.5">
            <span>60%</span>
            <span className="text-[#FBBF24]/80">95% Fog</span>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-2.5">
            <span className="text-[#D4D4D8] font-medium">Wind Speed</span>
            <span className={`font-bold tabular-nums ${windColor.text}`}>{windKmh.toFixed(1)} km/h</span>
          </div>
          <input
            type="range"
            min="2"
            max="14"
            step="0.5"
            value={windKmh}
            onChange={(e) => {
              setWindKmh(parseFloat(e.target.value));
              setHasManualOverride(true);
            }}
            className={`w-full ${windColor.accent}`}
          />
          <div className="flex justify-between text-[11px] text-[#71717A] mt-1.5">
            <span>2 km/h Calm</span>
            <span>14 km/h</span>
          </div>
        </div>
      </div>

      {/* Controls row: Dialect + Conflict checkbox + Run Button */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div className="flex items-center gap-2.5">
            <span className="text-xs text-[#9CA3AF]">Dialect</span>
            <select
              value={simDialect}
              onChange={(e) => setSimDialect(e.target.value)}
              className="min-h-[40px] rounded-xl bg-[#0B0D11] border border-[#262E37] px-3 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#34D399]"
            >
              <option value="hindi">Hindi (हिन्दी)</option>
              <option value="bhojpuri">Bhojpuri (भोजपुरी)</option>
              <option value="maithili">Maithili (मैथिली)</option>
              <option value="english">English</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#D4D4D8] cursor-pointer">
            <input
              type="checkbox"
              checked={forceBlightCo}
              onChange={(e) => {
                setForceBlightCo(e.target.checked);
                setHasManualOverride(true);
              }}
              className="rounded bg-[#0B0D11] border-[#262E37] accent-[#FBBF24]"
            />
            <span>Add Midnight Fog Co-Risk</span>
          </label>
        </div>

        <button
          type="button"
          onClick={() => handleRunEvaluation({ silentSafe: true })}
          disabled={evaluating || !selectedPlot}
          className={`inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold fk-press disabled:opacity-60 ${riskTheme.playBtn}`}
        >
          {evaluating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Zap className="w-4 h-4" />
          )}
          {evaluating ? "Evaluating..." : "Run Risk Evaluation"}
        </button>
      </div>

      {/* Output: Safe (Smart Reassurance & All-Clear Notice) vs Alert Dispatch Panel */}
      {result && evalRisk === "SAFE" && (
        <div className="pt-6 border-t border-[#1E242B] space-y-5 fk-fade-up">
          <div className="rounded-xl bg-[#34D399]/10 border border-[#34D399]/20 px-4 py-3.5 flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-xl bg-[#34D399]/15 flex items-center justify-center text-[#34D399] shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#F4F4F5]">
                {result.advisory_dispatch?.notice_type === "ALL_CLEAR"
                  ? "All-Clear SMS Dispatched"
                  : safeManualSent || result.advisory_dispatch?.silent === false
                  ? "Safe Reassurance SMS Dispatched"
                  : "Crop Safe — Silent Daily Mode"}
              </div>
              <div className="text-xs text-[#A1A1AA] mt-0.5">
                {result.advisory_dispatch?.notice_type === "ALL_CLEAR"
                  ? "Previous alert cleared — farmer notified that nothing is needed tonight."
                  : "Auto-sent on Day 1 or when alerts clear; use the SMS panel below for manual check-ins."}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-xl bg-[#0B0D11] border border-[#1E242B] p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#6EE7B7] flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#34D399]" />
                  Safe Reassurance ({simDialect})
                </div>
                <p className="text-sm leading-7 text-[#F4F4F5] font-devanagari bg-[#131720] rounded-xl p-4">
                  {advisory?.display_text}
                </p>
              </div>
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() =>
                    playVoiceAdvisory(advisory?.polly_plain_text || advisory?.display_text)
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl text-xs font-bold fk-press shrink-0 ${
                    isPlaying ? riskTheme.stopBtn : riskTheme.playBtn
                  }`}
                >
                  {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? "Stop" : "Play Voice Preview"}
                </button>
                <div className="flex-1 flex items-center justify-center gap-1 h-7 px-2">
                  {WAVE_BARS.map((h, idx) => (
                    <span
                      key={idx}
                      style={{
                        height: isPlaying
                          ? `${Math.max(22, (h + (audioState.progress % 37) + idx * 13) % 95)}%`
                          : `${Math.round(h * 0.45)}%`,
                      }}
                      className={`w-1 rounded-full transition-all duration-300 ${
                        isPlaying ? "bg-[#34D399] animate-pulse" : "bg-[#262E37]"
                      }`}
                    />
                  ))}
                </div>
                <Volume2 className="w-4 h-4 text-[#34D399] shrink-0" />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl bg-[#0B0D11] border border-[#1E242B] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F4F4F5] inline-flex items-center gap-2">
                    <MessageSquare className="w-3.5 h-3.5 text-[#34D399]" />
                    Safe SMS Preview
                  </span>
                  <div className="flex rounded-lg overflow-hidden border border-[#262E37] text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSmsLang("hi")}
                      className={`px-2.5 py-1 font-semibold ${
                        smsLang === "hi" ? "bg-[#10B981] text-[#052E16]" : "bg-[#101318] text-[#CBD5E1]"
                      }`}
                    >
                      हिंदी
                    </button>
                    <button
                      type="button"
                      onClick={() => setSmsLang("en")}
                      className={`px-2.5 py-1 font-semibold ${
                        smsLang === "en" ? "bg-[#10B981] text-[#052E16]" : "bg-[#101318] text-[#CBD5E1]"
                      }`}
                    >
                      EN
                    </button>
                  </div>
                </div>

                <div className="bg-[#131720] rounded-xl p-4 text-xs whitespace-pre-line font-devanagari text-[#E4E4E7] leading-relaxed">
                  {smsLang === "hi" ? smsMeta?.sms_hi : smsMeta?.sms_en}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {result.advisory_dispatch?.silent !== false && !safeManualSent && (
                  <button
                    type="button"
                    disabled={safeSending}
                    onClick={() => handleRunEvaluation({ silentSafe: false })}
                    className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-xs font-bold text-[#052E16] fk-press inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {safeSending ? "Sending..." : "Send Safe SMS Now"}
                  </button>
                )}
                <a
                  href={smsMeta?.whatsapp_broadcast_url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[40px] px-4 rounded-xl bg-[#171B22] hover:bg-[#1F242D] border border-[#262E37] text-xs font-semibold text-[#E4E4E7] inline-flex items-center justify-center gap-2 fk-press"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#34D399]" />
                  WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {result && evalRisk !== "SAFE" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-6 border-t border-[#1E242B] fk-fade-up">
          {/* Left 7 cols: Voice & Text Advisory */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-2 text-xs font-semibold ${riskTheme.headerText}`}>
                  <Sparkles className={`w-3.5 h-3.5 ${riskTheme.iconColor}`} />
                  Voice &amp; Text Advisory ({simDialect})
                </span>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${riskTheme.badge}`}
                >
                  {riskTheme.label}
                </span>
              </div>

              <p className="text-sm leading-7 text-[#F4F4F5] font-devanagari bg-[#131720] rounded-xl p-4">
                {advisory?.display_text}
              </p>

              {/* Collapsible Audio Script (Progressive Disclosure) */}
              <div>
                <button
                  type="button"
                  onClick={() => setScriptOpen((v) => !v)}
                  aria-expanded={scriptOpen}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#9CA3AF] hover:text-[#E4E4E7] transition"
                >
                  <span>Audio Script (Advanced)</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      scriptOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {scriptOpen && (
                  <p className="mt-2 text-xs leading-relaxed text-[#7DD3FC] font-mono bg-[#131720] rounded-xl p-3.5 break-words fk-fade-up">
                    {advisory?.polly_script}
                  </p>
                )}
              </div>
            </div>

            {/* Clean Audio Waveform Player */}
            <div className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() =>
                    playVoiceAdvisory(
                      advisory?.polly_plain_text || advisory?.display_text,
                      audioMeta?.audio_url || ""
                    )
                  }
                  className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl text-xs font-bold fk-press shrink-0 ${
                    isPlaying ? riskTheme.stopBtn : riskTheme.playBtn
                  }`}
                >
                  {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? "Stop" : "Play Voice Preview"}
                </button>

                <div className="flex-1 flex items-center justify-center gap-1 h-8 px-2">
                  {WAVE_BARS.map((h, idx) => {
                    const barPct = ((idx + 1) / WAVE_BARS.length) * 100;
                    const filled = isPlaying && audioState.progress >= barPct;
                    return (
                      <span
                        key={idx}
                        style={{
                          height: isPlaying
                            ? `${Math.max(22, (h + (audioState.progress % 37) + idx * 13) % 95)}%`
                            : `${Math.round(h * 0.45)}%`,
                          transitionDelay: `${idx * 18}ms`,
                        }}
                        className={`w-1 rounded-full transition-all duration-300 ${
                          isPlaying
                            ? filled
                              ? riskTheme.barActive
                              : riskTheme.barPulse
                            : "bg-[#262E37]"
                        }`}
                      />
                    );
                  })}
                </div>

                <Volume2 className={`w-4 h-4 shrink-0 ${riskTheme.iconColor}`} />
              </div>

              {audioState.mode === "unsupported" && audioState.message && (
                <p className="text-[11px] text-[#FCA5A5]">{audioState.message}</p>
              )}

              <div className="text-[11px] text-[#9CA3AF] flex items-center justify-between pt-1">
                <span>Short audio link</span>
                <a
                  href={audioMeta?.audio_url}
                  target="_blank"
                  rel="noreferrer"
                  className={`${riskTheme.headerText} hover:underline font-mono`}
                >
                  {audioMeta?.short_audio_label || `fasalkavach.in/a/${selectedPlot?.plot_id}`}
                </a>
              </div>
            </div>
          </div>

          {/* Right 5 cols: Clean SMS Preview + Shared Household + WhatsApp */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-xl bg-[#0B0D11] border border-[#1E242B] p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F4F5]">
                  <MessageSquare className={`w-3.5 h-3.5 ${riskTheme.iconColor}`} />
                  SMS Preview
                </div>
                <div className="flex rounded-lg overflow-hidden border border-[#262E37] text-[10px]">
                  <button
                    type="button"
                    onClick={() => setSmsLang("hi")}
                    className={`px-2.5 py-1 font-semibold ${
                      smsLang === "hi" ? "bg-[#10B981] text-[#052E16]" : "bg-[#101318] text-[#D4D4D8]"
                    }`}
                  >
                    हिंदी
                  </button>
                  <button
                    type="button"
                    onClick={() => setSmsLang("en")}
                    className={`px-2.5 py-1 font-semibold ${
                      smsLang === "en" ? "bg-[#10B981] text-[#052E16]" : "bg-[#101318] text-[#D4D4D8]"
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              <div className="bg-[#131720] rounded-xl p-4 text-xs whitespace-pre-line font-devanagari text-[#E4E4E7] leading-relaxed">
                {smsLang === "hi" ? smsMeta?.sms_hi : smsMeta?.sms_en}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A]">
                <span>To: {selectedPlot?.phone_number}</span>
                <button
                  type="button"
                  onClick={async () => {
                    const txt = smsLang === "hi" ? smsMeta?.sms_hi : smsMeta?.sms_en;
                    if (!txt) return;
                    try {
                      await navigator.clipboard.writeText(txt);
                      setSmsCopied(true);
                      window.setTimeout(() => setSmsCopied(false), 1800);
                    } catch {
                      // ignore clipboard errors
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold fk-press ${
                    smsCopied
                      ? "bg-[#34D399]/15 border-[#34D399]/35 text-[#6EE7B7]"
                      : "bg-[#171B22] border-[#262E37] text-[#D4D4D8] hover:text-[#F4F4F5]"
                  }`}
                >
                  {smsCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {smsCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            {householdDigest && (
              <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/20 p-4 text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-semibold text-[#7DD3FC]">
                  <Users className="w-3.5 h-3.5" />
                  Shared Phone Digest ({householdDigest.plot_count} plots)
                </div>
                <p className="text-[11px] text-[#E4E4E7] whitespace-pre-line font-devanagari leading-relaxed">
                  {householdDigest.consolidated_sms_hi}
                </p>
              </div>
            )}

            <a
              href={householdDigest?.whatsapp_broadcast_url || smsMeta?.whatsapp_broadcast_url}
              target="_blank"
              rel="noreferrer"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-xs font-bold text-[#052E16] transition"
            >
              <Share2 className="w-4 h-4" />
              Share Alert on WhatsApp
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
