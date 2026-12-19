import React, { useEffect, useState } from "react";
import { Camera, Upload, Volume2, Square, X, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react";
import { analyzeLeafPhoto } from "../services/api";
import {
  playAdvisoryAudio,
  stopAdvisoryAudio,
  subscribeAudioPlayer,
} from "../utils/audioPlayer";
import { LeafTriageEmptyIllustration } from "./ui/PastoralChrome";

const WAVE_BARS = [32, 62, 86, 44, 92, 58, 76, 40, 82, 50, 70, 42];

function compressLeafImageFile(file, maxDim = 1024, quality = 0.82) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        try {
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL("image/jpeg", quality);
          resolve({ preview: compressed, mime: "image/jpeg", base64: compressed });
        } catch {
          resolve({ preview: rawDataUrl, mime: file.type || "image/jpeg", base64: rawDataUrl });
        }
      };
      img.onerror = () =>
        resolve({ preview: rawDataUrl, mime: file.type || "image/jpeg", base64: rawDataUrl });
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const DEMO_SAMPLES = [
  {
    id: "blight",
    label: "Potato Leaf — Dark Water-Soaked Spots",
    hint: "late blight lesion",
    crop: "Potato",
  },
  {
    id: "frost",
    label: "Tomato Leaf — Curled Blackened Tips",
    hint: "frost burn pala",
    crop: "Tomato",
  },
  {
    id: "healthy",
    label: "Potato Leaf — Deep Green Foliage",
    hint: "healthy green",
    crop: "Potato",
  },
];

export default function LeafTriageModal({
  isOpen,
  onClose,
  defaultCrop = "Potato",
  defaultDialect = "hindi",
  farmerPov = false,
  onTriageComplete,
}) {
  const [cropType, setCropType] = useState(defaultCrop);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [fileMeta, setFileMeta] = useState({ name: "", type: "image/jpeg", base64: "" });
  const [loading, setLoading] = useState(false);
  const [verdict, setVerdict] = useState(null);
  const [audioState, setAudioState] = useState({
    activeId: null,
    isPlaying: false,
    mode: "idle",
    progress: 0,
    message: "",
  });

  useEffect(() => subscribeAudioPlayer(setAudioState), []);

  useEffect(() => {
    setCropType(defaultCrop);
  }, [defaultCrop]);

  useEffect(() => {
    if (!isOpen) {
      stopAdvisoryAudio();
    }
  }, [isOpen]);

  const speaking = audioState.isPlaying && audioState.activeId === "leaf-verdict";

  if (!isOpen) return null;

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const processed = await compressLeafImageFile(file);
    setPreviewUrl(processed.preview);
    setFileMeta({
      name: file.name,
      type: processed.mime,
      base64: processed.base64,
    });
    setVerdict(null);
  };

  const runTriage = async (demoHint = "", overrideCrop = cropType) => {
    stopAdvisoryAudio();
    setLoading(true);
    const res = await analyzeLeafPhoto({
      imageBase64: fileMeta.base64,
      mediaType: fileMeta.type,
      filename: fileMeta.name || demoHint,
      cropType: overrideCrop,
      demoHint,
      dialect: defaultDialect,
    });
    setVerdict(res);
    onTriageComplete?.({
      ...res,
      id: `tri-${Date.now()}`,
      previewUrl: demoHint ? null : previewUrl,
      analyzedAt: new Date().toISOString(),
    });
    setLoading(false);
  };

  const speakVerdict = () => {
    if (!verdict) return;
    playAdvisoryAudio({
      id: "leaf-verdict",
      audioUrl: verdict.audio?.audio_url || "",
      mockAudio: Boolean(verdict.audio?.mock_audio ?? true),
      text: (verdict.verdict_lines_hi || []).join(" "),
      dialect: defaultDialect,
    });
  };

  const isLight = farmerPov;

  return (
    <div
      className={`fixed inset-0 z-50 backdrop-blur-sm flex items-center justify-center p-4 ${
        isLight ? "bg-[#0F5E2E]/25" : "bg-slate-950/80"
      }`}
    >
      <div
        className={`rounded-3xl max-w-xl w-full shadow-2xl overflow-hidden ${
          isLight
            ? "bg-white text-[#1E293B]"
            : "bg-slate-900 border border-slate-700 text-white"
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            isLight ? "border-[#E5EBE7]" : "border-slate-800"
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isLight ? "bg-[#DFF2DB] text-[#0F5E2E]" : "bg-emerald-500/15 text-emerald-400"
              }`}
            >
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <h3
                className={`text-base font-extrabold font-devanagari ${
                  isLight ? "text-[#1E293B]" : "text-white"
                }`}
              >
                {farmerPov
                  ? "पत्ता जांच · Crop Leaf Check"
                  : "Photo-Based Leaf Blight Triage (Amazon Bedrock Vision)"}
              </h3>
              <p className={`text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                {farmerPov
                  ? "पत्ती की फोटो से झुलसा रोग या पाला की पहचान करें"
                  : "Distinguishes Late Blight vs. Radiative Frost Burn vs. Healthy Leaf"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Leaf Triage"
            className={`min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl transition ${
              isLight
                ? "text-slate-500 hover:text-[#0F5E2E] hover:bg-[#DFF2DB]"
                : "text-slate-400 hover:text-white hover:bg-slate-800"
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Crop selector */}
          <div className="space-y-2">
            <label
              className={`block text-sm font-bold ${
                isLight ? "text-[#1E293B]" : "text-slate-300"
              }`}
            >
              Crop · फसल चुनें
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: "Potato", label: "Potato (आलू)" },
                { id: "Tomato", label: "Tomato (टमाटर)" },
                { id: "Mustard", label: "Mustard (सरसों)" },
                { id: "Peas", label: "Peas (मटर)" },
              ].map((c) => {
                const active = cropType === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCropType(c.id)}
                    className={`min-h-[44px] px-2.5 rounded-xl text-xs font-bold font-devanagari transition ${
                      isLight
                        ? active
                          ? "bg-[#0F5E2E] text-white shadow-sm"
                          : "bg-[#DFF2DB]/65 text-[#0F2E1A] hover:bg-[#DFF2DB]"
                        : active
                        ? "bg-[#2E8B57] text-white"
                        : "bg-slate-950 border border-slate-700 text-slate-300"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Upload / Camera box */}
          <label
            className={`block border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition ${
              isLight
                ? "border-[#2E8B57]/35 hover:border-[#0F5E2E] bg-[#FFF7EB]/70"
                : "border-slate-700 hover:border-[#2E8B57] bg-slate-950/60"
            }`}
          >
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
            {previewUrl ? (
              <div className="space-y-2">
                <img
                  src={previewUrl}
                  alt="Uploaded leaf preview"
                  className={`max-h-48 mx-auto rounded-xl object-contain ${
                    isLight ? "shadow-sm" : "border border-slate-800"
                  }`}
                />
                <div
                  className={`text-xs font-semibold ${
                    isLight ? "text-[#0F5E2E]" : "text-emerald-300"
                  }`}
                >
                  {fileMeta.name} · Tap to change photo
                </div>
              </div>
            ) : (
              <div className="py-2 space-y-2">
                {isLight ? (
                  <LeafTriageEmptyIllustration />
                ) : (
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center mx-auto text-[#2E8B57]">
                    <Upload className="w-6 h-6" />
                  </div>
                )}
                <div
                  className={`text-sm font-bold ${
                    isLight ? "text-[#1E293B]" : "text-white"
                  }`}
                >
                  {farmerPov
                    ? "Take Photo or Upload Leaf Image"
                    : "Click to upload crop leaf photo"}
                </div>
                <div className={`text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                  {farmerPov
                    ? "पत्ती की साफ फोटो चुनें (JPEG या PNG)"
                    : "JPEG or PNG · Or use a quick sample preset below for live demo"}
                </div>
              </div>
            )}
          </label>

          {previewUrl && (
            <button
              type="button"
              onClick={() => runTriage("")}
              disabled={loading}
              className={`w-full min-h-[50px] py-2.5 rounded-2xl text-sm sm:text-base font-extrabold text-white transition ${
                isLight
                  ? "bg-[#0F5E2E] hover:bg-[#0F5E2E] shadow-sm"
                  : "bg-emerald-600 hover:bg-emerald-500"
              }`}
            >
              {loading
                ? farmerPov
                  ? "जांच हो रही है..."
                  : "Analyzing Leaf with Bedrock Vision..."
                : farmerPov
                ? "पत्ती की जांच करें · Check Leaf"
                : "Analyze Uploaded Leaf Photo"}
            </button>
          )}

          {!farmerPov && (
            <div>
              <div className="text-[11px] text-slate-400 mb-1.5">Quick Demo Presets:</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {DEMO_SAMPLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setCropType(s.crop);
                      runTriage(s.hint, s.crop);
                    }}
                    className="text-left p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 transition"
                  >
                    <div className="font-semibold text-emerald-300">{s.crop}</div>
                    <div className="mt-0.5 text-slate-300">{s.label}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Verdict */}
          {verdict && (
            <div
              className={`rounded-2xl p-4 space-y-3 ${
                isLight
                  ? "bg-[#DFF2DB]"
                  : "bg-slate-950 border border-slate-700"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {verdict.diagnosis === "HEALTHY" ? (
                    <CheckCircle2 className="w-6 h-6 text-[#16A34A] shrink-0" />
                  ) : (
                    <AlertTriangle
                      className={`w-6 h-6 shrink-0 ${
                        verdict.diagnosis === "FROST_BURN"
                          ? "text-[#DC2626]"
                          : "text-[#D97706]"
                      }`}
                    />
                  )}
                  <div>
                    <div
                      className={`text-base font-extrabold font-devanagari ${
                        isLight ? "text-[#1E293B]" : "text-white"
                      }`}
                    >
                      {verdict.diagnosis_label_hi}
                    </div>
                    <div className={`text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                      {verdict.diagnosis_label_en} · {verdict.confidence_pct}% match
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={speakVerdict}
                  className={`inline-flex items-center gap-1.5 px-4 min-h-[48px] rounded-xl text-xs font-bold text-white shrink-0 transition ${
                    isLight
                      ? speaking
                        ? "bg-[#E8503E]"
                        : "bg-[#0F5E2E] hover:bg-[#2E8B57]"
                      : speaking
                      ? "bg-[#E8503E]"
                      : "bg-[#2E8B57] hover:bg-[#0F5E2E]"
                  }`}
                >
                  {speaking ? <Square className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  <span className="font-devanagari">
                    {speaking ? "Stop / रोकें" : "Listen to Verdict · सुनें"}
                  </span>
                </button>
              </div>

              {speaking && (
                <div className="flex items-center gap-1.5 h-5 px-2">
                  {WAVE_BARS.map((h, i) => (
                    <span
                      key={i}
                      style={{
                        height: `${Math.max(28, (h + (audioState.progress % 31) + i * 9) % 96)}%`,
                      }}
                      className={`w-1.5 rounded-full transition-all duration-200 ${
                        isLight ? "bg-[#2E8B57] animate-pulse" : "bg-emerald-400 animate-pulse"
                      }`}
                    />
                  ))}
                </div>
              )}
              {audioState.mode === "unsupported" && audioState.message && (
                <p className="text-xs text-[#D97706] font-medium">{audioState.message}</p>
              )}

              {Array.isArray(verdict.observed_symptoms) && verdict.observed_symptoms.length > 0 && (
                <div className={`rounded-xl px-3 py-2 text-xs ${isLight ? "bg-white/80 text-slate-700" : "bg-slate-900/70 text-slate-300"}`}>
                  <span className="font-bold">Observed: </span>
                  {verdict.observed_symptoms.join(" · ")}
                </div>
              )}

              <ul className="space-y-2 text-sm font-devanagari">
                {verdict.verdict_lines_hi.map((line, i) => (
                  <li
                    key={i}
                    className={`flex items-start gap-2 p-3 rounded-xl ${
                      isLight ? "bg-white text-[#1E293B]" : "bg-slate-900/90 text-slate-100"
                    }`}
                  >
                    <Sparkles
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        isLight ? "text-[#0F5E2E]" : "text-emerald-400"
                      }`}
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className={`text-[10px] ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                Engine: {verdict.model_used || "vision"} {verdict.is_fallback ? "(fallback)" : "· Live AI"}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
