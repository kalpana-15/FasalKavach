import React, { useEffect, useRef } from "react";
import L from "leaflet";
import { MapPin, Crosshair } from "lucide-react";

const RISK_META = {
  CRITICAL_FROST: { color: "#DC2626", label: "Critical Frost (पाला)", bg: "bg-red-600" },
  BLIGHT_WATCH: { color: "#D97706", label: "Blight Watch (झुलसा)", bg: "bg-amber-600" },
  SAFE: { color: "#16A34A", label: "Safe (सुरक्षित)", bg: "bg-green-600" },
};

const DISTRICT_CENTERS = {
  ALL: { center: [25.55, 85.45], zoom: 9 },
  Nalanda: { center: [25.2, 85.4], zoom: 11 },
  Samastipur: { center: [25.84, 85.76], zoom: 11 },
  Vaishali: { center: [25.72, 85.28], zoom: 11 },
};

export default function RiskMap({
  plots,
  selectedPlotId,
  onSelectPlot,
  pinAdjustMode,
  draftCoords,
  onUpdateDraftCoords,
  variant = "dark",
}) {
  const isLight = variant === "light";
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const draftMarkerRef = useRef(null);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DISTRICT_CENTERS.ALL.center,
      zoom: DISTRICT_CENTERS.ALL.zoom,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    ro?.observe(mapContainerRef.current);

    return () => {
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Render plot markers
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    plots.forEach((plot) => {
      const risk = plot.evaluation?.risk_level || "SAFE";
      const meta = RISK_META[risk] || RISK_META.SAFE;
      const isSelected = plot.plot_id === selectedPlotId;
      const isFrost = risk === "CRITICAL_FROST";

      const html = `
        <div style="position:relative; width:28px; height:28px; display:flex; align-items:center; justify-content:center;">
          ${
            isFrost
              ? `<span class="frost-pulse" style="position:absolute; width:28px; height:28px; border-radius:9999px; background:${meta.color}; opacity:0.45;"></span>`
              : ""
          }
          <span style="
            position:relative;
            width:${isSelected ? "20px" : "15px"};
            height:${isSelected ? "20px" : "15px"};
            border-radius:9999px;
            background:${meta.color};
            border:${isSelected ? "3px solid #ffffff" : "2px solid #0f172a"};
            box-shadow:0 2px 8px rgba(0,0,0,0.6);
          "></span>
        </div>
      `;

      const icon = L.divIcon({
        html,
        className: "",
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([plot.latitude, plot.longitude], { icon });
      marker.bindTooltip(
        `<div style="font-size:12px;line-height:1.3;">
          <strong>${plot.farmer_name}</strong> · ${plot.crop_type}<br/>
          <span>${plot.village}, ${plot.district}</span> ·
          <strong style="color:${meta.color}">${risk.replace("_", " ")}</strong>
        </div>`,
        { direction: "top", offset: [0, -10] }
      );
      marker.on("click", () => onSelectPlot(plot.plot_id));
      marker.addTo(layer);
    });
  }, [plots, selectedPlotId, onSelectPlot]);

  // Handle interactive map pin placement for ambiguous PIN onboarding
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (draftMarkerRef.current) {
      map.removeLayer(draftMarkerRef.current);
      draftMarkerRef.current = null;
    }

    if (!pinAdjustMode || !draftCoords) return;

    const draftIcon = L.divIcon({
      html: `<div style="width:24px;height:24px;border-radius:9999px;background:#38bdf8;border:3px solid #ffffff;box-shadow:0 0 12px rgba(56,189,248,0.8);"></div>`,
      className: "",
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    const dMarker = L.marker([draftCoords.latitude, draftCoords.longitude], {
      icon: draftIcon,
      draggable: true,
    }).addTo(map);

    dMarker.bindTooltip("Drag pin or click map to adjust farm location", {
      permanent: true,
      direction: "top",
      offset: [0, -12],
    });

    dMarker.on("dragend", (e) => {
      const { lat, lng } = e.target.getLatLng();
      onUpdateDraftCoords({
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lng.toFixed(4)),
      });
    });

    draftMarkerRef.current = dMarker;
    map.setView([draftCoords.latitude, draftCoords.longitude], 12);

    const handleClick = (e) => {
      onUpdateDraftCoords({
        latitude: Number(e.latlng.lat.toFixed(4)),
        longitude: Number(e.latlng.lng.toFixed(4)),
      });
    };

    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
      if (draftMarkerRef.current) {
        map.removeLayer(draftMarkerRef.current);
        draftMarkerRef.current = null;
      }
    };
  }, [pinAdjustMode, draftCoords, onUpdateDraftCoords]);

  const handleDistrictZoom = (key) => {
    const cfg = DISTRICT_CENTERS[key];
    if (cfg && mapRef.current) {
      mapRef.current.setView(cfg.center, cfg.zoom, { animate: true });
    }
  };

  return (
    <div
      className={`rounded-2xl overflow-hidden ${
        isLight
          ? "bg-white border border-[#E5E7EB] shadow-[0_4px_16px_-6px_rgba(15,46,26,0.08)]"
          : "bg-slate-900 border border-slate-800 shadow-xl"
      }`}
    >
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
          isLight ? "border-[#E5E7EB] bg-[#F8FBF9]" : "border-slate-800"
        }`}
      >
        <div className="flex items-center gap-2">
          <MapPin className={`w-4 h-4 ${isLight ? "text-[#2E8B57]" : "text-emerald-400"}`} />
          <h2 className={`text-sm font-bold ${isLight ? "text-[#0F2E1A]" : "text-white"}`}>
            Village Microclimate Risk Map
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {Object.keys(DISTRICT_CENTERS).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => handleDistrictZoom(key)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition ${
                isLight
                  ? "bg-white hover:bg-[#DFF2DB] text-[#0F2E1A] border-[#E5E7EB]"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700"
              }`}
            >
              {key === "ALL" ? "All Districts" : key}
            </button>
          ))}
        </div>
      </div>

      {pinAdjustMode && (
        <div className="px-4 py-2 bg-[#DFF2DB] border-b border-[#2E8B57]/20 flex items-center gap-2 text-xs text-[#0F5E2E]">
          <Crosshair className="w-4 h-4 text-[#2E8B57] shrink-0" />
          <span>
            <strong>Pin Adjustment Active:</strong> Click anywhere on the map or drag the pin
            ({draftCoords?.latitude}, {draftCoords?.longitude}).
          </span>
        </div>
      )}

      <div ref={mapContainerRef} className="w-full h-[340px] sm:h-[380px] z-0" />

      <div
        className={`px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
          isLight
            ? "bg-[#F8FBF9] border-[#E5E7EB] text-[#475569]"
            : "bg-slate-950/70 border-slate-800 text-slate-300"
        }`}
      >
        <div className="flex flex-wrap items-center gap-4">
          {Object.entries(RISK_META).map(([key, meta]) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${meta.bg}`} />
              <span>{meta.label}</span>
            </span>
          ))}
        </div>
        <span className="text-slate-400">Click any farm dot to inspect hyperlocal telemetry</span>
      </div>
    </div>
  );
}
