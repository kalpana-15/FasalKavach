import React, { useEffect, useRef, useState } from "react";
import {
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
import { playAdvisoryAudio, stopAdvisoryAudio } from "../utils/audioPlayer";

const PRESETS = [
  {
    label: "Clear Frost Night",
    temp: 2.5,
    rh: 88,
    wind: 2.2,
    cloud: 10,
    forceBlight: false,
  },
  {
    label: "Dense Fog Blight",
    temp: 10.0,
    rh: 94,
    wind: 3.5,
    cloud: 82,
    forceBlight: false,
  },
  {
    label: "Frost + Morning Fog",
    temp: 3.0,
    rh: 93,
    wind: 2.0,
    cloud: 12,
    forceBlight: true,
  },
  {
    label: "Normal Night",
    temp: 8.5,
    rh: 72,
    wind: 8.0,
    cloud: 30,
    forceBlight: false,
  },
];

const WAVE_BARS = [24, 48, 72, 38, 86, 60, 92, 44, 78, 56, 88, 34, 70, 50, 82, 40, 66, 30, 54, 76, 42, 64, 36, 52];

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
  const [simDialect, setSimDialect] = useState(selectedPlot?.dialect || "hindi");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState(null);
  const [smsLang, setSmsLang] = useState("hi");
  const [isPlaying, setIsPlaying] = useState(false);
  const audioTimerRef = useRef(null);

  useEffect(() => {
    if (selectedPlot?.dialect) {
      setSimDialect(selectedPlot.dialect);
    }
  }, [selectedPlot?.plot_id]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, []);

  const stopPlayback = () => {
    stopAdvisoryAudio();
    setIsPlaying(false);
  };

  const playVoiceAdvisory = (textToSpeak) => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    const audioMeta = result?.advisory_dispatch?.audio;
    setIsPlaying(true);
    playAdvisoryAudio({
      id: "weather-sim-advisory",
      audioUrl: audioMeta?.audio_url || "",
      mockAudio: Boolean(audioMeta?.mock_audio ?? true),
      text: textToSpeak,
      dialect: simDialect,
      onEnd: () => setIsPlaying(false),
    });
  };

  const applyPreset = (p) => {
    setTempC(p.temp);
    setRhPct(p.rh);
    setWindKmh(p.wind);
    setCloudPct(p.cloud);
    setForceBlightCo(p.forceBlight);
  };

  const handleRunEvaluation = async () => {
    if (!selectedPlot) return;
    stopPlayback();
    setEvaluating(true);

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
    });

    setResult(simResult);
    onEvaluationComplete(selectedPlot.plot_id, simResult.evaluation, simDialect);
    setEvaluating(false);
  };

  const advisory = result?.advisory_dispatch?.advisory;
  const audioMeta = result?.advisory_dispatch?.audio;
  const smsMeta = result?.advisory_dispatch?.sms;
  const householdDigest = result?.household_digest;
  const evalRisk = result?.evaluation?.risk_level;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl">
      {/* Title & Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-emerald-400" />
            Live &ldquo;Tonight&rsquo;s Weather Simulator&rdquo; (4:00 PM IST Pipeline)
          </h2>
          <p className="text-xs text-slate-400">
            Target Plot:{" "}
            <span className="text-emerald-300 font-semibold">
              {selectedPlot?.farmer_name} — {selectedPlot?.crop_type} ({selectedPlot?.village},{" "}
              {selectedPlot?.district})
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applyPreset(p)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 border border-slate-700 transition"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4 bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-medium">Overnight Min Temp</span>
            <span className="font-bold text-sky-300">{tempC.toFixed(1)}°C</span>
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
          <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
            <span>2°C (Frost)</span>
            <span>10°C</span>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-medium">Relative Humidity</span>
            <span className="font-bold text-amber-300">{rhPct}%</span>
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
          <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
            <span>60%</span>
            <span>95% (Fog/Blight)</span>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-slate-300 font-medium">Wind Speed</span>
            <span className="font-bold text-emerald-300">{windKmh.toFixed(1)} km/h</span>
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
          <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
            <span>2 km/h (Calm)</span>
            <span>14 km/h</span>
          </div>
        </div>
      </div>

      {/* Controls row: Dialect + Conflict checkbox + Run Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Dialect:</span>
            <select
              value={simDialect}
              onChange={(e) => setSimDialect(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="hindi">Hindi (हिन्दी)</option>
              <option value="bhojpuri">Bhojpuri (भोजपुरी)</option>
              <option value="maithili">Maithili (मैथिली)</option>
              <option value="english">English</option>
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={forceBlightCo}
              onChange={(e) => setForceBlightCo(e.target.checked)}
              className="rounded bg-slate-950 border-slate-600 text-amber-500"
            />
            <span>Simulate Midnight Fog Co-Risk</span>
          </label>
        </div>

        <button
          type="button"
          onClick={handleRunEvaluation}
          disabled={evaluating || !selectedPlot}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-sm font-bold text-white shadow-lg shadow-emerald-950/50 transition disabled:opacity-60"
        >
          <Zap className="w-4 h-4" />
          {evaluating ? "Evaluating Pipeline..." : "Run 4:00 PM Risk Evaluation"}
        </button>
      </div>

      {/* Output: Safe (No Alert Sent) vs Alert Dispatch Panel */}
      {result && evalRisk === "SAFE" && (
        <div className="pt-3 border-t border-slate-800">
          <div className="rounded-xl bg-emerald-950/40 border border-emerald-600/40 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#16A34A]/20 border border-[#16A34A]/50 flex items-center justify-center text-[#16A34A]">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  Safe — Map Marker Turned Green (No Alert Sent)
                </div>
                <div className="text-xs text-emerald-200 mt-0.5">
                  Adj Min {result.evaluation?.adjusted_t_min}°C · Dew Depression ΔT{" "}
                  {result.evaluation?.dew_point_depression}°C · Wind{" "}
                  {result.evaluation?.wind_speed_kmh} km/h — no SMS/voice dispatch triggered to prevent alert fatigue.
                </div>
              </div>
            </div>
            <span className="px-3 py-1 rounded-lg bg-[#16A34A] text-white text-xs font-bold">
              SAFE
            </span>
          </div>
        </div>
      )}

      {result && evalRisk !== "SAFE" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-800">
          {/* Left 7 cols: Dual Bedrock Output + Polly Waveform Player */}
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  Amazon Bedrock Dual Advisory ({simDialect.toUpperCase()})
                </span>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    evalRisk === "CRITICAL_FROST"
                      ? "bg-red-600 text-white"
                      : evalRisk === "BLIGHT_WATCH"
                      ? "bg-amber-600 text-white"
                      : "bg-green-600 text-white"
                  }`}
                >
                  {evalRisk}
                </span>
              </div>

              <div className="mb-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  1. Farmer Display Text (Natural {simDialect})
                </div>
                <p className="text-sm leading-relaxed text-white font-devanagari bg-slate-900/90 rounded-lg p-2.5 border border-slate-800">
                  {advisory?.display_text}
                </p>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  2. Phonetic Polly SSML Script (Kajal hi-IN · 400ms Pause Before Action)
                </div>
                <p className="text-xs leading-relaxed text-sky-200 font-mono bg-slate-900/70 rounded-lg p-2 border border-slate-800 break-words">
                  {advisory?.polly_script}
                </p>
              </div>
            </div>

            {/* Animated Polly Audio Waveform Player */}
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => playVoiceAdvisory(advisory?.polly_plain_text || advisory?.display_text)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition shrink-0 ${
                    isPlaying
                      ? "bg-red-600 hover:bg-red-500 text-white"
                      : "bg-emerald-600 hover:bg-emerald-500 text-white"
                  }`}
                >
                  {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? "Stop Voice" : "Play Polly MP3"}
                </button>

                {/* Waveform bars */}
                <div className="flex-1 flex items-center justify-center gap-1 h-9 px-2">
                  {WAVE_BARS.map((h, idx) => (
                    <span
                      key={idx}
                      style={{
                        height: isPlaying ? `${Math.max(20, ((h + idx * 13) % 95))}%` : `${Math.round(h * 0.45)}%`,
                        transitionDelay: `${idx * 18}ms`,
                      }}
                      className={`w-1.5 rounded-full transition-all duration-300 ${
                        isPlaying ? "bg-emerald-400 animate-pulse" : "bg-slate-700"
                      }`}
                    />
                  ))}
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[11px] font-semibold text-slate-200 flex items-center justify-end gap-1">
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    Polly Kajal (hi-IN)
                  </div>
                  <div className="text-[10px] text-slate-400">22.05kHz MP3 · S3</div>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-400 font-mono">
                <a
                  href={audioMeta?.audio_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:underline shrink-0"
                >
                  {audioMeta?.short_audio_label || `fasalkavach.in/a/${selectedPlot?.plot_id}`}
                </a>
                <span className="truncate">S3: {audioMeta?.audio_url}</span>
              </div>
            </div>
          </div>

          {/* Right 5 cols: Mobile Phone Frame SMS Preview + Shared Phone Digest + WhatsApp */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl bg-slate-950 border-2 border-slate-700 p-3 shadow-inner">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  SMS Preview (Amazon SNS)
                </div>
                <div className="flex rounded-lg overflow-hidden border border-slate-700 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setSmsLang("hi")}
                    className={`px-2 py-0.5 font-semibold ${
                      smsLang === "hi" ? "bg-emerald-600 text-white" : "bg-slate-900 text-slate-300"
                    }`}
                  >
                    फसलकवच
                  </button>
                  <button
                    type="button"
                    onClick={() => setSmsLang("en")}
                    className={`px-2 py-0.5 font-semibold ${
                      smsLang === "en" ? "bg-emerald-600 text-white" : "bg-slate-900 text-slate-300"
                    }`}
                  >
                    FASALKAVACH
                  </button>
                </div>
              </div>

              <div className="bg-slate-900 rounded-xl p-2.5 border border-slate-800 text-xs whitespace-pre-line font-devanagari text-slate-100 leading-relaxed">
                {smsLang === "hi"
                  ? smsMeta?.primary_sms || smsMeta?.sms_hi
                  : smsMeta?.sms_en}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400">
                <span>To: {selectedPlot?.phone_number} ({simDialect})</span>
                <span
                  className={`font-bold ${
                    result?.advisory_dispatch?.sns?.status === "dispatched_textbee" ||
                    result?.advisory_dispatch?.sns?.status === "dispatched"
                      ? "text-emerald-400"
                      : "text-amber-400"
                  }`}
                >
                  {result?.advisory_dispatch?.sns?.status === "dispatched_textbee"
                    ? "SMS Sent (TextBee)"
                    : result?.advisory_dispatch?.sns?.status
                    ? `Status: ${result.advisory_dispatch.sns.status}`
                    : "Local Preview"}
                </span>
              </div>
            </div>

            {householdDigest && (
              <div className="rounded-xl bg-sky-950/40 border border-sky-700/50 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-sky-300 mb-1">
                  <Users className="w-3.5 h-3.5" />
                  Shared Household Digest ({householdDigest.plot_count} plots grouped)
                </div>
                <p className="text-[11px] text-sky-100 whitespace-pre-line font-devanagari">
                  {householdDigest.consolidated_sms_hi}
                </p>
              </div>
            )}

            <a
              href={householdDigest?.whatsapp_broadcast_url || smsMeta?.whatsapp_broadcast_url}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-green-600 hover:bg-green-500 text-xs font-bold text-white transition shadow"
            >
              <Share2 className="w-4 h-4" />
              1-Tap WhatsApp Volunteer Broadcast (wa.me)
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
