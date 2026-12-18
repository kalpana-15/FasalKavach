import React, { useEffect, useRef } from "react";
import L from "leaflet";

export default function MiniLocationMap({ latitude, longitude, onChange }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [latitude, longitude],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 18,
    }).addTo(map);

    const pinIcon = L.divIcon({
      html: `<div style="width:24px;height:24px;border-radius:9999px;background:#14532D;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></div>`,
      className: "",
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    const marker = L.marker([latitude, longitude], {
      icon: pinIcon,
      draggable: true,
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      onChangeRef.current({
        latitude: Number(pos.lat.toFixed(4)),
        longitude: Number(pos.lng.toFixed(4)),
      });
    });

    map.on("click", (e) => {
      const next = {
        latitude: Number(e.latlng.lat.toFixed(4)),
        longitude: Number(e.latlng.lng.toFixed(4)),
      };
      marker.setLatLng([next.latitude, next.longitude]);
      onChangeRef.current(next);
    });

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    ro?.observe(containerRef.current);

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    const curr = marker.getLatLng();
    if (
      Math.abs(curr.lat - latitude) > 0.0002 ||
      Math.abs(curr.lng - longitude) > 0.0002
    ) {
      marker.setLatLng([latitude, longitude]);
      map.setView([latitude, longitude], Math.max(map.getZoom(), 12), {
        animate: true,
      });
    }
  }, [latitude, longitude]);

  return (
    <div className="space-y-1.5">
      <div
        ref={containerRef}
        className="h-52 w-full rounded-2xl overflow-hidden bg-[#F0F5F2] shadow-inner"
      />
      <p className="text-xs font-medium text-slate-600">
        Tap the map or drag the green pin to mark your village field ({latitude}, {longitude}).
      </p>
    </div>
  );
}
