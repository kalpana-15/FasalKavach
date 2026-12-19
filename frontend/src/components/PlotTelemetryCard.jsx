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
    cardBorder: "border-[#F87171]/35",
    badge: "bg-[#F87171]/15 text-[#FCA5A5] border-[#F87171]/35",
    pill: "bg-[#F87171]/15 text-[#FCA5A5]",
    accent: "text-[#F87171]",
    label: "Critical Frost",
    icon: ThermometerSnowflake,
  },
  BLIGHT_WATCH: {
    cardBorder: "border-[#FBBF24]/35",
    badge: "bg-[#FBBF24]/15 text-[#FDE68A] border-[#FBBF24]/35",
    pill: "bg-[#FBBF24]/15 text-[#FDE68A]",
    accent: "text-[#FBBF24]",
    label: "Blight Watch",
    icon: CloudFog,
  },
  SAFE: {
    cardBorder: "border-[#1E242B]",
    badge: "bg-[#34D399]/15 text-[#6EE7B7] border-[#34D399]/30",
    pill: "bg-[#34D399]/15 text-[#6EE7B7]",
    accent: "text-[#34D399]",
    label: "Safe",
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
    <div className={`rounded-2xl bg-[#101318] border ${style.cardBorder} p-4 sm:p-5 space-y-4`}>
      {/* Header — Single clear status badge (no duplicate risk badges) */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-[#F4F4F5] truncate">{plot.farmer_name}</h3>
            {sharedPhoneCount > 1 && (
              <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-[#38BDF8]/12 text-[#7DD3FC]">
                <Phone className="w-3 h-3" />
                {sharedPhoneCount} plots
              </span>
            )}
          </div>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            {plot.crop_type} ({plot.growth_stage}) · {plot.village}, {plot.district} ·{" "}
            <span className="capitalize">{plot.dialect || "hindi"}</span>
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 ${style.badge}`}
        >
          <RiskIcon className="w-3.5 h-3.5" />
          {style.label}
        </span>
      </div>

      {/* Primary Action Strip (Most critical operator info first) */}
      <div
        className={`rounded-xl px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 border ${
          isSpraySafe
            ? "bg-[#34D399]/10 border-[#34D399]/25 text-[#A7F3D0]"
            : "bg-[#F87171]/10 border-[#F87171]/25 text-[#FECACA]"
        }`}
      >
        <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
          {isSpraySafe ? (
            <Clock className="w-4 h-4 text-[#34D399] shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-[#F87171] shrink-0" />
          )}
          <span className="text-[#F4F4F5]">
            {safeWindow.action_window || "Irrigate 4:30 PM – 6:45 PM"}
          </span>
        </div>
        <span className="text-[11px] opacity-85">{safeWindow.spray_reason}</span>
      </div>

      {/* District vs Ground Forecast Gap (Clean scannable contrast) */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-[#0B0D11] p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[#71717A] font-semibold">
            District Report
          </div>
          <div className="text-xl font-bold text-[#D4D4D8] tabular-nums">
            {ev.city_forecast_temp ?? 7.5}°C
          </div>
          <div className="text-[11px] text-[#34D399]">Appears safe</div>
        </div>

        <div className="rounded-xl bg-[#0B0D11] border border-[#10B981]/20 p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[#34D399] font-semibold">
            Ground Min
          </div>
          <div className="text-xl font-bold text-[#F4F4F5] tabular-nums">
            {ev.adjusted_t_min ?? 3.1}°C
          </div>
          <div className="text-[11px] text-[#9CA3AF]">
            Dew {ev.dew_point ?? 2.0}°C
            {ev.time_to_impact_hour ? ` · Peak ${ev.time_to_impact_hour}` : ""}
          </div>
        </div>
      </div>

      {/* Conflict Alert Banner (Only when relevant) */}
      {ev.blight_co_risk && ev.conflict_caution && (
        <div className="rounded-xl bg-[#FBBF24]/10 border border-[#FBBF24]/25 px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#FDE68A]">
          <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
          <span>{ev.conflict_caution}</span>
        </div>
      )}

      {/* 4 Key Signals (Ultra-clean single-row density, zero formula clutter) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-[#1E242B]">
        <div className="px-2 py-1.5">
          <div className="text-[10px] text-[#71717A] flex items-center gap-1">
            <ThermometerSnowflake className="w-3 h-3 text-[#34D399]" />
            Offset
          </div>
          <div className="text-sm font-semibold text-[#F4F4F5] tabular-nums mt-0.5">
            {deltaLocal > 0 ? `+${deltaLocal}` : deltaLocal}°C
          </div>
        </div>

        <div className="px-2 py-1.5">
          <div className="text-[10px] text-[#71717A] flex items-center gap-1">
            <Droplets className="w-3 h-3 text-[#22D3EE]" />
            Dew ΔT
          </div>
          <div className="text-sm font-semibold text-[#F4F4F5] tabular-nums mt-0.5">
            {ev.dew_point_depression ?? 1.3}°C
          </div>
        </div>

        <div className="px-2 py-1.5">
          <div className="text-[10px] text-[#71717A] flex items-center gap-1">
            <CloudFog className="w-3 h-3 text-[#FBBF24]" />
            Fog / RH
          </div>
          <div className="text-sm font-semibold text-[#F4F4F5] tabular-nums mt-0.5">
            {ev.consecutive_fog_hours ?? 0}h · {ev.relative_humidity_pct ?? 85}%
          </div>
        </div>

        <div className="px-2 py-1.5">
          <div className="text-[10px] text-[#71717A] flex items-center gap-1">
            <Wind className="w-3 h-3 text-[#34D399]" />
            Wind
          </div>
          <div className="text-sm font-semibold text-[#F4F4F5] tabular-nums mt-0.5">
            {ev.wind_speed_kmh ?? 3.0} km/h
          </div>
        </div>
      </div>
    </div>
  );
}
