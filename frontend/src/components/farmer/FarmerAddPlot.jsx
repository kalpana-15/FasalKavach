import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  CloudFog,
  Flower2,
  Leaf,
  MapPin,
  MessageSquare,
  Phone,
  PlusCircle,
  Search,
  Sprout,
  ThermometerSnowflake,
  User,
  Users,
  Volume2,
  Wheat,
} from "lucide-react";
import { lookupPinCode, registerNewPlot } from "../../services/api";
import { formatPhoneE164, normalizePhone10 } from "../../utils/routing";
import MiniLocationMap from "./MiniLocationMap";

const CROPS = [
  { id: "Potato", label: "Potato", hi: "आलू", icon: Sprout },
  { id: "Mustard", label: "Mustard", hi: "सरसों", icon: Wheat },
  { id: "Tomato", label: "Tomato", hi: "टमाटर", icon: Flower2 },
  { id: "Peas", label: "Peas", hi: "मटर", icon: Leaf },
];

const STAGES = [
  { id: "Seedling", label: "Seedling" },
  { id: "Vegetative", label: "Vegetative" },
  { id: "Flowering", label: "Flowering" },
  { id: "Tuber/Pod", label: "Tuber / Pod" },
];

const DIALECTS = [
  { id: "hindi", label: "Hindi", hi: "हिंदी" },
  { id: "bhojpuri", label: "Bhojpuri", hi: "भोजपुरी" },
  { id: "maithili", label: "Maithili", hi: "मैथिली" },
  { id: "english", label: "English", hi: "English" },
];

const BENEFITS = [
  {
    icon: Volume2,
    title: "4:00 PM Daily Voice Alert",
    sub: "शाम 4 बजे आपकी भाषा में आवाज़ चेतावनी",
  },
  {
    icon: MessageSquare,
    title: "SMS Backup for Feature Phones",
    sub: "बिना इंटरनेट वाले फोन पर भी SMS अलर्ट",
  },
  {
    icon: Camera,
    title: "Free Leaf Blight Check",
    sub: "पत्ती की फोटो से पाला व झुलसा की मुफ्त जांच",
  },
];

const RISK_BADGE_META = {
  SAFE: {
    label: "Safe / सुरक्षित",
    bg: "bg-[#F0FDF4] text-[#16A34A]",
    icon: CheckCircle2,
  },
  BLIGHT_WATCH: {
    label: "Blight Watch / झुलसा निगरानी",
    bg: "bg-[#FFFBEB] text-[#D97706]",
    icon: CloudFog,
  },
  CRITICAL_FROST: {
    label: "Critical Frost / गंभीर पाला",
    bg: "bg-[#FEF2F2] text-[#DC2626]",
    icon: ThermometerSnowflake,
  },
};

export default function FarmerAddPlot({
  initialPhone,
  initialFarmerName = "",
  allPlots,
  clusterOffsets,
  onPlotCreated,
  onViewRiskCard,
  onBackToHome,
}) {
  const [form, setForm] = useState({
    farmer_name: initialFarmerName || "",
    land_name: "",
    phone_number: normalizePhone10(initialPhone || ""),
    shared_phone: Boolean(initialFarmerName),
    pin_code: "801302",
    village: "Hilsa",
    district: "Nalanda",
    state: "Bihar",
    crop_type: "Potato",
    growth_stage: "Tuber/Pod",
    area_value: "1.5",
    area_unit: "bigha",
    dialect: "hindi",
  });
  const [coords, setCoords] = useState({ latitude: 25.3182, longitude: 85.2804 });
  const [pinLookupInfo, setPinLookupInfo] = useState(null);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [confirmedResult, setConfirmedResult] = useState(null);

  const handlePinLookup = async () => {
    const cleanPin = form.pin_code.replace(/\D/g, "").slice(0, 6);
    if (cleanPin.length !== 6) {
      setPinLookupInfo({
        type: "error",
        message: "Please enter a 6-digit village PIN code.",
      });
      return;
    }
    setLookingUp(true);
    setPinLookupInfo(null);
    const geo = await lookupPinCode(cleanPin);
    setForm((prev) => ({
      ...prev,
      pin_code: cleanPin,
      village: geo.village,
      district: geo.district,
      state: geo.state,
    }));
    setCoords({ latitude: geo.latitude, longitude: geo.longitude });

    if (geo.isFallback) {
      setPinLookupInfo({
        type: "fallback",
        message: "Using Block center location — you can adjust the pin below",
      });
      setShowMiniMap(true);
    } else {
      setPinLookupInfo({
        type: "resolved",
        message: `${geo.village}, ${geo.district}`,
      });
    }
    setLookingUp(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const tenPhone = normalizePhone10(form.phone_number);
    if (!form.farmer_name.trim()) {
      setErrorMsg("Please enter the farmer's name.");
      return;
    }
    if (tenPhone.length !== 10) {
      setErrorMsg("Please enter a valid 10-digit mobile number.");
      return;
    }
    setErrorMsg("");
    setSubmitting(true);

    const result = await registerNewPlot(
      {
        ...form,
        phone_number: formatPhoneE164(tenPhone),
        latitude: coords.latitude,
        longitude: coords.longitude,
      },
      allPlots,
      clusterOffsets
    );

    setSubmitting(false);
    onPlotCreated(result.plot, tenPhone);
    setConfirmedResult({
      plot: result.plot,
      evaluation: result.evaluation,
      tenPhone,
    });
  };

  const handleAddAnotherOnPhone = () => {
    const savedPhone = confirmedResult?.tenPhone || normalizePhone10(form.phone_number);
    const savedName = confirmedResult?.plot?.farmer_name || form.farmer_name;
    setConfirmedResult(null);
    setErrorMsg("");
    setForm((prev) => ({
      ...prev,
      farmer_name: savedName,
      land_name: "",
      phone_number: savedPhone,
      shared_phone: true,
      crop_type: prev.crop_type === "Potato" ? "Mustard" : "Potato",
      growth_stage: "Vegetative",
    }));
  };

  // Confirmation Card State
  if (confirmedResult) {
    const { plot, evaluation, tenPhone } = confirmedResult;
    const riskLevel = evaluation?.risk_level || "SAFE";
    const riskBadge = RISK_BADGE_META[riskLevel] || RISK_BADGE_META.SAFE;
    const RiskIcon = riskBadge.icon;
    const cropInfo = CROPS.find((c) => c.id === plot.crop_type);
    const dialectInfo = DIALECTS.find((d) => d.id === plot.dialect);

    return (
      <div className="max-w-xl mx-auto">
        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-[0_10px_35px_-10px_rgba(20,83,45,0.14)] space-y-6 text-center">
          <div className="w-16 h-16 rounded-full bg-[#F0FDF4] text-[#16A34A] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-[#1E293B]">
              Plot Registered!
            </h1>
            <p className="text-lg font-bold text-[#166534] font-devanagari">
              खेत जुड़ गया — आज शाम 4 बजे से अलर्ट चालू हो जाएगा
            </p>
          </div>

          {/* Mini Summary */}
          <div className="rounded-2xl bg-[#F0F5F2] p-4 text-left grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="block text-xs font-semibold text-slate-500">Farmer</span>
              <span className="font-bold text-[#1E293B]">
                {plot.farmer_name}
                {plot.land_name ? ` · ${plot.land_name}` : ""}
              </span>
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-500">Crop &amp; Stage</span>
              <span className="font-bold text-[#1E293B] font-devanagari">
                {plot.crop_type} ({cropInfo?.hi || ""}) · {plot.growth_stage}
              </span>
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-500">Village</span>
              <span className="font-bold text-[#1E293B]">
                {plot.village}, {plot.district}
              </span>
            </div>
            <div>
              <span className="block text-xs font-semibold text-slate-500">Language</span>
              <span className="font-bold text-[#1E293B] font-devanagari">
                {dialectInfo?.label || "Hindi"} ({dialectInfo?.hi || "हिंदी"})
              </span>
            </div>
          </div>

          {/* Tonight's Initial Risk Status Preview */}
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Tonight&apos;s Initial Risk Status
            </p>
            <div
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-base font-extrabold font-devanagari ${riskBadge.bg}`}
            >
              <RiskIcon className="w-5 h-5 shrink-0" />
              <span>{riskBadge.label}</span>
            </div>
          </div>

          {/* Two Clear Confirmation Actions */}
          <div className="space-y-3 pt-2">
            <button
              type="button"
              onClick={() => onViewRiskCard(plot, tenPhone)}
              className="w-full min-h-[52px] px-5 rounded-2xl bg-[#14532D] hover:bg-[#166534] text-white text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition"
            >
              View My Risk Card
            </button>

            <button
              type="button"
              onClick={handleAddAnotherOnPhone}
              className="w-full min-h-[48px] px-5 rounded-2xl bg-[#F0F5F2] hover:bg-[#E2EDE6] text-[#14532D] text-sm font-bold inline-flex items-center justify-center gap-2 transition"
            >
              <PlusCircle className="w-4 h-4" />
              Add Another Land on This Phone
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
      {/* Quiet Desktop Summary Panel (Benefits in Hindi/English) */}
      <aside className="hidden md:block md:col-span-4 space-y-4 sticky top-24">
        <div className="bg-white rounded-3xl p-6 shadow-[0_6px_24px_-8px_rgba(20,83,45,0.1)] space-y-5">
          <div>
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#166534] hover:text-[#14532D] mb-3"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Home
            </button>
            <h2 className="text-xl font-extrabold text-[#1E293B]">
              Register Your Farm Plot
            </h2>
            <p className="text-base font-bold text-[#166534] font-devanagari mt-0.5">
              अपना खेत जोड़ें
            </p>
            <p className="text-sm text-slate-600 mt-1.5">
              Takes under 45 seconds. No password or email needed.
            </p>
          </div>

          <div className="space-y-3">
            {BENEFITS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl bg-[#F0F5F2] p-3.5 flex items-start gap-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-white text-[#14532D] flex items-center justify-center shrink-0 shadow-sm">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#1E293B]">{item.title}</p>
                    <p className="text-xs font-medium text-slate-600 font-devanagari mt-0.5">
                      {item.sub}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Main Elevated Registration Card */}
      <form
        onSubmit={handleSubmit}
        className="md:col-span-8 bg-white rounded-3xl p-5 sm:p-7 shadow-[0_8px_30px_-8px_rgba(20,83,45,0.12)] space-y-7"
      >
        {/* Mobile Header + Back Link */}
        <div className="flex items-start justify-between gap-3 md:hidden">
          <div>
            <h1 className="text-xl font-extrabold text-[#1E293B]">
              Register Your Farm Plot
            </h1>
            <p className="text-base font-bold text-[#166534] font-devanagari">
              अपना खेत जोड़ें
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToHome}
            className="min-h-[44px] px-3.5 rounded-full bg-[#F0F5F2] text-sm font-bold text-[#14532D] inline-flex items-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Home
          </button>
        </div>

        {/* Section A: Farmer & Phone Details */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-[#166534]">
            <User className="w-4 h-4" />
            <span>1. Farmer &amp; Phone Details</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                Farmer Name · किसान का नाम
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Ramesh Kumar / रमेश कुमार"
                value={form.farmer_name}
                onChange={(e) => setForm((p) => ({ ...p, farmer_name: e.target.value }))}
                className="w-full min-h-[48px] rounded-2xl bg-[#F0F5F2] px-4 text-base text-[#1E293B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#166534]"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                10-Digit Mobile Number · मोबाइल नंबर
              </label>
              <div className="flex items-center rounded-2xl bg-[#F0F5F2] px-3.5 focus-within:ring-2 focus-within:ring-[#166534]">
                <Phone className="w-4 h-4 text-[#166534] mr-2 shrink-0" />
                <span className="text-sm font-bold text-slate-500 pr-2 border-r border-slate-300">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required
                  placeholder="9835011201"
                  value={form.phone_number}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, phone_number: normalizePhone10(e.target.value) }))
                  }
                  className="w-full min-h-[48px] bg-transparent pl-2.5 text-base font-bold text-[#1E293B] placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
              Land / Field Name (Optional) · ज़मीन का नाम
            </label>
            <input
              type="text"
              placeholder="e.g., North Field / नहर वाला खेत (helpful if you own multiple lands)"
              value={form.land_name}
              onChange={(e) => setForm((p) => ({ ...p, land_name: e.target.value }))}
              className="w-full min-h-[48px] rounded-2xl bg-[#F0F5F2] px-4 text-base text-[#1E293B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#166534]"
            />
          </div>

          {/* Multiple Lands / Shared Phone Toggle Card */}
          <label className="block rounded-2xl bg-[#F0F5F2] p-4 cursor-pointer hover:bg-[#E7EFEA] transition">
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={form.shared_phone}
                onChange={(e) => setForm((p) => ({ ...p, shared_phone: e.target.checked }))}
                className="w-5 h-5 rounded border-slate-400 text-[#14532D] focus:ring-[#166534] shrink-0"
              />
              <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-[#1E293B]">
                <Users className="w-4 h-4 text-[#166534] shrink-0" />
                <span>I own multiple lands / this phone is shared with family</span>
              </div>
            </div>
            {form.shared_phone && (
              <p className="mt-2 pl-8 text-sm font-medium text-[#14532D]">
                We&apos;ll combine alerts for all your lands &amp; family plots on this number into one consolidated daily SMS—no spam.
              </p>
            )}
          </label>
        </section>

        {/* Section B: Village Location (With Rural PIN Fallback) */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-[#166534]">
            <MapPin className="w-4 h-4" />
            <span>2. Village Location</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                6-Digit Village PIN Code
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pin_code}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, pin_code: e.target.value.replace(/\D/g, "") }))
                  }
                  placeholder="801302"
                  className="flex-1 min-h-[48px] rounded-2xl bg-[#F0F5F2] px-4 text-base font-bold text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#166534]"
                />
                <button
                  type="button"
                  onClick={handlePinLookup}
                  disabled={lookingUp}
                  className="min-h-[48px] px-4 rounded-2xl bg-[#166534] hover:bg-[#14532D] text-white text-sm font-bold inline-flex items-center gap-1.5 shrink-0 transition"
                >
                  <Search className="w-4 h-4" />
                  {lookingUp ? "..." : "Lookup"}
                </button>
              </div>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                Village / Block
              </label>
              <input
                type="text"
                value={form.village}
                onChange={(e) => setForm((p) => ({ ...p, village: e.target.value }))}
                className="w-full min-h-[48px] rounded-2xl bg-[#F0F5F2] px-4 text-base font-semibold text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#166534]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-sm font-bold text-[#1E293B] mb-1.5">
                District
              </label>
              <input
                type="text"
                value={form.district}
                onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                className="w-full min-h-[48px] rounded-2xl bg-[#F0F5F2] px-4 text-base font-semibold text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#166534]"
              />
            </div>
          </div>

          {pinLookupInfo?.type === "fallback" && (
            <div className="rounded-2xl bg-[#FFFBEB] px-4 py-3 flex items-center gap-2.5 text-sm font-bold text-[#D97706]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{pinLookupInfo.message}</span>
            </div>
          )}

          {pinLookupInfo?.type === "error" && (
            <p className="text-sm font-bold text-[#DC2626]">{pinLookupInfo.message}</p>
          )}

          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>
              Location: {form.village}, {form.district} ({coords.latitude}, {coords.longitude})
            </span>
            <button
              type="button"
              onClick={() => setShowMiniMap((v) => !v)}
              className="text-[#166534] font-bold hover:underline"
            >
              {showMiniMap ? "Hide map" : "Adjust pin on map"}
            </button>
          </div>

          {showMiniMap && (
            <MiniLocationMap
              latitude={coords.latitude}
              longitude={coords.longitude}
              onChange={setCoords}
            />
          )}
        </section>

        {/* Section C: Crop, Stage & Dialect */}
        <section className="space-y-5">
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-[#166534]">
            <Sprout className="w-4 h-4" />
            <span>3. Crop, Stage &amp; Dialect</span>
          </div>

          {/* Crop Selector Pills */}
          <div>
            <label className="block text-sm font-bold text-[#1E293B] mb-2">
              Crop · फसल चुनें
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {CROPS.map((crop) => {
                const Icon = crop.icon;
                const active = form.crop_type === crop.id;
                return (
                  <button
                    key={crop.id}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, crop_type: crop.id }))}
                    className={`min-h-[52px] px-3 py-2 rounded-2xl inline-flex items-center justify-center gap-2 text-sm font-bold transition ${
                      active
                        ? "bg-[#14532D] text-white shadow-sm"
                        : "bg-[#F0F5F2] text-[#1E293B] hover:bg-[#E2EDE6]"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="font-devanagari">
                      {crop.label} ({crop.hi})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Growth Stage Pills */}
          <div>
            <label className="block text-sm font-bold text-[#1E293B] mb-2">
              Growth Stage · फसल की अवस्था
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {STAGES.map((stage) => {
                const active = form.growth_stage === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, growth_stage: stage.id }))}
                    className={`min-h-[48px] px-3 rounded-2xl text-sm font-bold transition ${
                      active
                        ? "bg-[#14532D] text-white shadow-sm"
                        : "bg-[#F0F5F2] text-[#1E293B] hover:bg-[#E2EDE6]"
                    }`}
                  >
                    {stage.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Plot Area & Dialect */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
            <div className="sm:col-span-5">
              <label className="block text-sm font-bold text-[#1E293B] mb-2">
                Plot Area · रकबा
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={form.area_value}
                  onChange={(e) => setForm((p) => ({ ...p, area_value: e.target.value }))}
                  className="w-24 min-h-[48px] rounded-2xl bg-[#F0F5F2] px-3.5 text-base font-bold text-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#166534]"
                />
                <div className="flex-1 grid grid-cols-2 gap-1.5 bg-[#F0F5F2] p-1 rounded-2xl">
                  {[
                    { id: "bigha", label: "Bigha" },
                    { id: "acres", label: "Acre" },
                  ].map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, area_unit: u.id }))}
                      className={`min-h-[40px] rounded-xl text-sm font-bold transition ${
                        form.area_unit === u.id
                          ? "bg-white text-[#14532D] shadow-sm"
                          : "text-slate-600"
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="sm:col-span-7">
              <label className="block text-sm font-bold text-[#1E293B] mb-2">
                Preferred Voice &amp; SMS Dialect · भाषा
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {DIALECTS.map((d) => {
                  const active = form.dialect === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, dialect: d.id }))}
                      className={`min-h-[48px] px-2.5 py-1.5 rounded-2xl text-center transition ${
                        active
                          ? "bg-[#14532D] text-white shadow-sm"
                          : "bg-[#F0F5F2] text-[#1E293B] hover:bg-[#E2EDE6]"
                      }`}
                    >
                      <span className="block text-xs font-bold leading-tight">{d.label}</span>
                      <span
                        className={`block text-[11px] font-devanagari ${
                          active ? "text-emerald-100" : "text-slate-600"
                        }`}
                      >
                        {d.hi}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {errorMsg && (
          <p className="text-sm font-bold text-[#DC2626] bg-[#FEF2F2] rounded-2xl px-4 py-3">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[54px] rounded-2xl bg-[#14532D] hover:bg-[#166534] text-white text-base sm:text-lg font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
        >
          <CheckCircle2 className="w-5 h-5" />
          <span>{submitting ? "Saving Plot..." : "Save Plot & Check Tonight's Risk"}</span>
        </button>
      </form>
    </div>
  );
}
