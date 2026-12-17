import React, { useState } from "react";
import { Camera, Upload, Volume2, X, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react";
import { analyzeLeafPhoto } from "../services/api";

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

export default function LeafTriageModal({ isOpen, onClose, defaultCrop = "Potato" }) {
  const [cropType, setCropType] = useState(defaultCrop);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [fileMeta, setFileMeta] = useState({ name: "", type: "image/jpeg", base64: "" });
  const [loading, setLoading] = useState(false);
  const [verdict, setVerdict] = useState(null);
  const [speaking, setSpeaking] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPreviewUrl(reader.result);
      setFileMeta({
        name: file.name,
        type: file.type || "image/jpeg",
        base64: reader.result,
      });
      setVerdict(null);
    };
    reader.readAsDataURL(file);
  };

  const runTriage = async (demoHint = "", overrideCrop = cropType) => {
    setLoading(true);
    const res = await analyzeLeafPhoto({
      imageBase64: fileMeta.base64,
      mediaType: fileMeta.type,
      filename: fileMeta.name || demoHint,
      cropType: overrideCrop,
      demoHint,
    });
    setVerdict(res);
    setLoading(false);
  };

  const speakVerdict = () => {
    if (!verdict) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      if (speaking) {
        setSpeaking(false);
        return;
      }
      const text = verdict.verdict_lines_hi.join(" ");
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "hi-IN";
      u.rate = 0.94;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(u);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Photo-Based Leaf Blight Triage (Amazon Bedrock Vision)
              </h3>
              <p className="text-[11px] text-slate-400">
                Distinguishes Late Blight vs. Radiative Frost Burn vs. Healthy Leaf
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-300 font-medium">Crop Type:</label>
            <select
              value={cropType}
              onChange={(e) => setCropType(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-white"
            >
              <option value="Potato">Potato (आलू)</option>
              <option value="Tomato">Tomato (टमाटर)</option>
            </select>
          </div>

          {/* Upload box */}
          <label className="block border-2 border-dashed border-slate-700 hover:border-emerald-500/60 rounded-xl p-4 text-center cursor-pointer bg-slate-950/60 transition">
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            {previewUrl ? (
              <div className="space-y-2">
                <img
                  src={previewUrl}
                  alt="Uploaded leaf preview"
                  className="max-h-44 mx-auto rounded-lg object-contain border border-slate-800"
                />
                <div className="text-xs text-emerald-300">{fileMeta.name}</div>
              </div>
            ) : (
              <div className="py-3 space-y-1.5">
                <Upload className="w-7 h-7 text-emerald-400 mx-auto" />
                <div className="text-xs font-semibold text-white">
                  Click to upload Potato or Tomato leaf photo
                </div>
                <div className="text-[11px] text-slate-400">
                  JPEG or PNG · Or use a quick sample preset below for live demo
                </div>
              </div>
            )}
          </label>

          {previewUrl && (
            <button
              type="button"
              onClick={() => runTriage("")}
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition"
            >
              {loading ? "Analyzing Leaf with Bedrock Vision..." : "Analyze Uploaded Leaf Photo"}
            </button>
          )}

          {/* Quick Demo Sample Buttons */}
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

          {/* Verdict */}
          {verdict && (
            <div className="rounded-xl bg-slate-950 border border-slate-700 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {verdict.diagnosis === "HEALTHY" ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-amber-400" />
                  )}
                  <div>
                    <div className="text-sm font-bold text-white font-devanagari">
                      {verdict.diagnosis_label_hi}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {verdict.diagnosis_label_en} · Confidence {verdict.confidence_pct}%
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={speakVerdict}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {speaking ? "Stop Audio" : "Play Hindi Verdict"}
                </button>
              </div>

              <ul className="space-y-1.5 text-xs text-slate-100 font-devanagari">
                {verdict.verdict_lines_hi.map((line, i) => (
                  <li key={i} className="flex items-start gap-2 bg-slate-900/90 p-2 rounded-lg">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="text-[10px] text-slate-400">
                Model: {verdict.model_used} · Polly Kajal SSML ready
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
