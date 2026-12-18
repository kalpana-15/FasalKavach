import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudFog,
  Droplets,
  ShieldAlert,
  ThermometerSnowflake,
  Wind,
  Phone,
} from "lucide-react";

const RISK_STYLES = {
  CRITICAL_FROST: {
    badge: "bg-red-600 text-white border-red-400/50",
    panel: "border-red-500/40 bg-red-950/20",
    label: "CRITICAL FROST (गंभीर पाला)",
    icon: ThermometerSnowflake,
  },
  BLIGHT_WATCH: {
    badge: "bg-amber-600 text-white border-amber-400/50",
    panel: "border-amber-500/40 bg-amber-950/20",
    label: "BLIGHT WATCH (झुलसा सतर्कता)",
    icon: CloudFog,
  },
  SAFE: {
    badge: "bg-green-600 text-white border-green-400/50",
    panel: "border-emerald-500/30 bg-emerald-950/10",
    label: "SAFE (सुरक्षित)",
    icon: CheckCircle2,
  },
};

export default function PlotTelemetryCard({ plot, clusterOffset, sharedPhoneCount }) {
  if (!plot) return null;
  const ev = plot.evaluation || {};
  const risk = ev.risk_level || "SAFE";
  const style = RISK_STYLES[risk] || RISK_STYLES.SAFE;
  const RiskIcon = style.icon;
  const deltaLocal = clusterOffset?.delta_local ?? ev.delta_local ?? 0;
  const safeWindow = ev.safe_window || {};
  const isSpraySafe = safeWindow.spray_status === "SAFE";

  return (
    <div className={`rounded-2xl border p-4 sm:p-5 shadow-xl bg-slate-900 ${style.panel}`}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-white">{plot.farmer_name}</h3>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 capitalize">
              {plot.dialect || "hindi"}
            </span>
            {sharedPhoneCount > 1 && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-sky-900/60 text-sky-200 border border-sky-700/60">
                <Phone className="w-3 h-3" />
                Shared Phone ({sharedPhoneCount} plots)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {plot.village}, {plot.district} (PIN {plot.pin_code}) ·{" "}
            <span className="text-emerald-300 font-medium">
              {plot.crop_type} ({plot.growth_stage})
            </span>{" "}
            · {plot.area_value} {plot.area_unit} ({plot.area_acres} ac)
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border shadow ${style.badge}`}
        >
          <RiskIcon className="w-4 h-4" />
          {style.label}
        </span>
      </div>

      {/* City Forecast vs. FasalKavach Split-Screen Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Generic City / District Forecast
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-lg font-bold text-slate-200">
              {plot.district}: {ev.city_forecast_temp ?? 7.5}°C
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-950 text-emerald-400 border border-emerald-800">
              Reports Safe
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1.5">
            Broad 2m district air temp hides ground radiative cooling &amp; crop-row fog.
          </p>
        </div>

        <div className="rounded-xl bg-slate-950/90 border border-emerald-500/30 p-3">
          <div className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
            FasalKavach Ground Microclimate
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-lg font-bold text-white">
              Dew Pt {ev.dew_point ?? 2.0}°C · Wind {ev.wind_speed_kmh ?? 2.5} km/h
            </span>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                risk === "CRITICAL_FROST"
                  ? "bg-red-950 text-red-300 border border-red-700"
                  : risk === "BLIGHT_WATCH"
                  ? "bg-amber-950 text-amber-300 border border-amber-700"
                  : "bg-green-950 text-green-300 border border-green-700"
              }`}
            >
              {risk.replace("_", " ")}
            </span>
          </div>
          <p className="text-[11px] text-slate-300 mt-1.5">{ev.city_gap_reason}</p>
        </div>
      </div>

      {/* 4 Telemetry Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <ThermometerSnowflake className="w-3.5 h-3.5 text-sky-400" />
            Adj Min Temp
          </div>
          <div className="text-base font-bold text-white mt-0.5">
            {ev.adjusted_t_min ?? 3.1}°C
          </div>
          <div className="text-[10px] text-slate-400">
            δ_local: {deltaLocal > 0 ? `+${deltaLocal}` : deltaLocal}°C
            {ev.time_to_impact_hour ? ` · ${ev.time_to_impact_hour}` : ""}
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Droplets className="w-3.5 h-3.5 text-cyan-400" />
            Dew Depression
          </div>
          <div className="text-base font-bold text-white mt-0.5">
            ΔT {ev.dew_point_depression ?? 1.3}°C
          </div>
          <div className="text-[10px] text-slate-400">
            T_min − T_d (≤2.5°C trigger)
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <CloudFog className="w-3.5 h-3.5 text-amber-400" />
            Fog Streak
          </div>
          <div className="text-base font-bold text-white mt-0.5">
            {ev.consecutive_fog_hours ?? 0} hrs
          </div>
          <div className="text-[10px] text-slate-400">
            RH {ev.relative_humidity_pct ?? 85}% (≥90% blight)
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="text-[11px] text-slate-400 flex items-center gap-1">
            <Wind className="w-3.5 h-3.5 text-emerald-400" />
            Wind &amp; Cloud
          </div>
          <div className="text-base font-bold text-white mt-0.5">
            {ev.wind_speed_kmh ?? 3.0} km/h
          </div>
          <div className="text-[10px] text-slate-400">
            Cloud cover: {ev.cloud_cover_pct ?? 15}%
          </div>
        </div>
      </div>

      {/* Conflict Alert Banner (Frost + Blight Same Night) */}
      {ev.blight_co_risk && ev.conflict_caution && (
        <div className="mb-3 rounded-xl bg-amber-950/50 border border-amber-500/40 px-3 py-2 flex items-start gap-2 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{ev.conflict_caution}</span>
        </div>
      )}

      {/* Safe Spray & Irrigation Window Badge */}
      <div
        className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
          isSpraySafe
            ? "bg-emerald-950/40 border-emerald-600/40 text-emerald-200"
            : "bg-red-950/35 border-red-600/40 text-red-200"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          {isSpraySafe ? (
            <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>Safe Spray &amp; Irrigation Window:</span>
          <span className="text-white">{safeWindow.action_window || "Irrigate 4:30 PM – 6:45 PM"}</span>
        </div>
        <span className="text-[11px] opacity-90">{safeWindow.spray_reason}</span>
      </div>
    </div>
  );
}
