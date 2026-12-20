import React, { useEffect, useState } from "react";
import { X, Save, Trash2, MapPin, Phone, Sprout } from "lucide-react";

const CROPS = ["Potato", "Mustard", "Tomato", "Peas"];
const STAGES = ["Seedling", "Vegetative", "Flowering", "Tuber/Pod"];
const DIALECTS = [
  { id: "hindi", label: "Hindi (हिन्दी)" },
  { id: "bhojpuri", label: "Bhojpuri (भोजपुरी)" },
  { id: "maithili", label: "Maithili (मैथिली)" },
  { id: "english", label: "English" },
];

export default function EditPlotModal({
  isOpen,
  plot,
  role = "farmer", // "farmer" | "sarpanch" | "admin"
  theme = "light", // "light" | "dark"
  onClose,
  onSave,
  onDelete,
}) {
  const [form, setForm] = useState({
    farmer_name: "",
    land_name: "",
    phone_number: "",
    village: "",
    district: "",
    state: "Bihar",
    pin_code: "",
    crop_type: "Potato",
    growth_stage: "Vegetative",
    area_value: "1.0",
    area_unit: "bigha",
    dialect: "hindi",
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (plot && isOpen) {
      setForm({
        farmer_name: plot.farmer_name || "",
        land_name: plot.land_name || "",
        phone_number: plot.phone_number || plot.phone || "",
        village: plot.village || "",
        district: plot.district || "",
        state: plot.state || "Bihar",
        pin_code: plot.pin_code || "",
        crop_type: plot.crop_type || "Potato",
        growth_stage: plot.growth_stage || "Vegetative",
        area_value: String(plot.area_value ?? 1),
        area_unit: (plot.area_unit || "bigha").toLowerCase(),
        dialect: (plot.dialect || "hindi").toLowerCase(),
      });
      setConfirmDelete(false);
      setErrorMsg("");
    }
  }, [plot, isOpen]);

  if (!isOpen || !plot) return null;

  const isDark = theme === "dark";
  const canEditPhone = role === "admin" || role === "sarpanch";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.farmer_name.trim()) {
      setErrorMsg("Farmer name is required.");
      return;
    }
    if (!form.village.trim() || !form.district.trim()) {
      setErrorMsg("Village and district are required.");
      return;
    }
    setSaving(true);
    setErrorMsg("");
    try {
      const payload = {
        farmer_name: form.farmer_name.trim(),
        land_name: form.land_name.trim(),
        village: form.village.trim(),
        district: form.district.trim(),
        state: form.state.trim() || "Bihar",
        pin_code: form.pin_code.trim(),
        crop_type: form.crop_type,
        growth_stage: form.growth_stage,
        area_value: Number(form.area_value) || 1,
        area_unit: form.area_unit,
        dialect: form.dialect,
      };
      if (canEditPhone && form.phone_number.trim()) {
        payload.phone_number = form.phone_number.trim();
      }
      await onSave(plot.plot_id, payload);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || "Failed to update plot.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setErrorMsg("");
    try {
      await onDelete(plot.plot_id);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || "Failed to delete plot.");
      setDeleting(false);
    }
  };

  const inputCls = isDark
    ? "w-full min-h-[42px] rounded-xl bg-[#0B0D11] border border-[#262E37] px-3 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#10B981]"
    : "w-full min-h-[44px] rounded-xl bg-[#F8FBF9] border border-[#E5E7EB] px-3 text-sm text-[#0F2E1A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2E8B57]";

  const labelCls = isDark
    ? "block text-[11px] font-semibold text-[#9CA3AF] mb-1"
    : "block text-xs font-bold text-[#0F2E1A] mb-1";

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm ${
        isDark ? "bg-black/70" : "bg-[#0F2E1A]/40"
      }`}
    >
      <div
        className={`w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col ${
          isDark
            ? "bg-[#101318] border border-[#262E37] text-[#F4F4F5]"
            : "bg-white border border-[#E5E7EB] text-[#0F2E1A]"
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            isDark ? "border-[#1E242B]" : "border-[#E5E7EB]"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                isDark
                  ? "bg-[#10B981]/15 text-[#34D399]"
                  : "bg-[#DFF2DB] text-[#0F5E2E]"
              }`}
            >
              <Sprout className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-extrabold leading-tight font-devanagari">
                Edit Plot Details · खेत संपादित करें
              </h3>
              <p className={`text-[11px] ${isDark ? "text-[#9CA3AF]" : "text-[#475569]"}`}>
                ID: {plot.plot_id}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition ${
              isDark
                ? "hover:bg-[#1E242B] text-[#9CA3AF]"
                : "hover:bg-[#F1F5F9] text-[#475569]"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className={labelCls}>Farmer Name / किसान नाम *</label>
              <input
                type="text"
                required
                value={form.farmer_name}
                onChange={(e) => setForm({ ...form, farmer_name: e.target.value })}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Field / Plot Name</label>
              <input
                type="text"
                value={form.land_name}
                onChange={(e) => setForm({ ...form, land_name: e.target.value })}
                placeholder="e.g. Main Field"
                className={inputCls}
              />
            </div>

            {canEditPhone && (
              <div className="sm:col-span-2">
                <label className={labelCls}>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" /> Registered Mobile Number (+91)
                  </span>
                </label>
                <input
                  type="tel"
                  value={form.phone_number}
                  onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                  className={inputCls}
                />
              </div>
            )}

            <div>
              <label className={labelCls}>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> Village / गाँव *
                </span>
              </label>
              <input
                type="text"
                required
                value={form.village}
                onChange={(e) => setForm({ ...form, village: e.target.value })}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>District / जिला *</label>
              <input
                type="text"
                required
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>PIN Code</label>
              <input
                type="text"
                maxLength={6}
                value={form.pin_code}
                onChange={(e) =>
                  setForm({ ...form, pin_code: e.target.value.replace(/\D/g, "") })
                }
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Language / भाषा</label>
              <select
                value={form.dialect}
                onChange={(e) => setForm({ ...form, dialect: e.target.value })}
                className={inputCls}
              >
                {DIALECTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Crop / फसल</label>
              <select
                value={form.crop_type}
                onChange={(e) => setForm({ ...form, crop_type: e.target.value })}
                className={inputCls}
              >
                {CROPS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Growth Stage / अवस्था</label>
              <select
                value={form.growth_stage}
                onChange={(e) => setForm({ ...form, growth_stage: e.target.value })}
                className={inputCls}
              >
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Area / क्षेत्रफल</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={form.area_value}
                onChange={(e) => setForm({ ...form, area_value: e.target.value })}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>Unit / इकाई</label>
              <select
                value={form.area_unit}
                onChange={(e) => setForm({ ...form, area_unit: e.target.value })}
                className={inputCls}
              >
                <option value="bigha">Bigha</option>
                <option value="acres">Acres</option>
              </select>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/40 px-3.5 py-2.5 text-xs font-semibold text-red-500">
              {errorMsg}
            </div>
          )}

          {/* Footer actions */}
          <div
            className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2.5 ${
              isDark ? "border-[#1E242B]" : "border-[#E5E7EB]"
            }`}
          >
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[42px] px-3.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-bold text-red-500 inline-flex items-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Plot
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="min-h-[42px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white transition disabled:opacity-60"
                >
                  {deleting ? "Deleting..." : "Confirm Delete"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={`min-h-[42px] px-2.5 rounded-xl text-xs font-semibold ${
                    isDark ? "text-[#9CA3AF] hover:bg-[#1E242B]" : "text-[#475569] hover:bg-[#F1F5F9]"
                  }`}
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold border transition ${
                  isDark
                    ? "border-[#262E37] text-[#D4D4D8] hover:bg-[#1E242B]"
                    : "border-[#E5E7EB] text-[#475569] hover:bg-[#F8FBF9]"
                }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-xl bg-[#0F5E2E] hover:bg-[#2E8B57] text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
