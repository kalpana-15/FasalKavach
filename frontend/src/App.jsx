import React, { useCallback, useEffect, useState } from "react";
import {
  INITIAL_CLUSTER_OFFSETS,
  INITIAL_FEEDBACK_HISTORY,
  INITIAL_MOCK_PLOTS,
} from "./data/mockPlots";
import TopRoleBar from "./components/TopRoleBar";
import FarmerMode from "./components/farmer/FarmerMode";
import MorningCheck from "./components/morning/MorningCheck";
import AdminConsole from "./components/admin/AdminConsole";
import LeafTriageModal from "./components/LeafTriageModal";
import {
  InstallBanner,
  IosInstallModal,
  OfflineBanner,
  UpdateToast,
} from "./components/PWAChrome";
import { usePWA } from "./pwa/usePWA";
import {
  buildPathForRole,
  normalizePhone10,
  parseRoute,
} from "./utils/routing";
import { stopVoicePlayback } from "./utils/voice";

const STORAGE_KEY = "fasalkavach_pwa_state_v1";
const PHONE_STORAGE_KEY = "fasalkavach_farmer_phone_v3";

const INITIAL_TRIAGE_HISTORY = [
  {
    id: "tri-seed-1",
    crop_type: "Potato",
    diagnosis: "LATE_BLIGHT",
    diagnosis_label_hi: "झुलसा रोग (Late Blight)",
    diagnosis_label_en: "Early Late Blight Lesions",
    confidence_pct: 91,
    verdict_lines_hi: [
      "पत्तियों के किनारों पर गहरे भूरे-काले पानी जैसे धब्बे झुलसा रोग के शुरुआती लक्षण हैं।",
      "कल सुबह कोहरा छंटने के बाद मैनकोज़ेब (Mancozeb 75% WP, 2 ग्राम/लीटर) का छिड़काव करें।",
    ],
    analyzedAt: "2026-12-17T08:20:00+05:30",
  },
  {
    id: "tri-seed-2",
    crop_type: "Tomato",
    diagnosis: "FROST_BURN",
    diagnosis_label_hi: "पाला चोट (Frost Burn)",
    diagnosis_label_en: "Radiative Frost Cell Damage",
    confidence_pct: 89,
    verdict_lines_hi: [
      "ऊपरी पत्तियों का झुलसा हुआ, मुड़ा और मुरझाया रंग रात के पाले से कोशिका जमने का संकेत है।",
      "आज शाम 7 बजे से पहले हल्की सिंचाई करें ताकि मिट्टी का तापमान बना रहे।",
    ],
    analyzedAt: "2026-12-17T07:45:00+05:30",
  },
];

function loadPersistedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.plots) || parsed.plots.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadSavedPhone(routePhone) {
  if (routePhone) return routePhone;
  try {
    const saved = localStorage.getItem(PHONE_STORAGE_KEY);
    const clean = normalizePhone10(saved || "");
    if (clean.length === 10) return clean;
  } catch {
    // ignore
  }
  return "";
}

export default function App() {
  const initialRoute = parseRoute(window.location.pathname, window.location.search);
  const persisted = loadPersistedState();

  const [role, setRole] = useState(initialRoute.role);
  const [routePhone, setRoutePhone] = useState(initialRoute.phoneParam);
  const [routePlotId, setRoutePlotId] = useState(initialRoute.plotParam);
  const [farmerTab, setFarmerTab] = useState(initialRoute.farmerTab || "home");
  const [adminTab, setAdminTab] = useState(initialRoute.adminTab || "map");

  const [plots, setPlots] = useState(() => persisted?.plots || INITIAL_MOCK_PLOTS);
  const [clusterOffsets, setClusterOffsets] = useState(
    () => persisted?.clusterOffsets || INITIAL_CLUSTER_OFFSETS
  );
  const [feedbackHistory, setFeedbackHistory] = useState(
    () => persisted?.feedbackHistory || INITIAL_FEEDBACK_HISTORY
  );
  const [triageHistory, setTriageHistory] = useState(
    () => persisted?.triageHistory || INITIAL_TRIAGE_HISTORY
  );
  const [selectedPlotId, setSelectedPlotId] = useState(
    () => persisted?.selectedPlotId || INITIAL_MOCK_PLOTS[0].plot_id
  );
  const [farmerPhone, setFarmerPhone] = useState(() =>
    loadSavedPhone(initialRoute.phoneParam)
  );
  const [leafModalOpen, setLeafModalOpen] = useState(
    initialRoute.action === "triage"
  );
  const [installBannerDismissed, setInstallBannerDismissed] = useState(false);

  const pwa = usePWA();

  // Persist app state locally for offline PWA continuity
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          plots,
          clusterOffsets,
          feedbackHistory,
          triageHistory,
          selectedPlotId,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [plots, clusterOffsets, feedbackHistory, triageHistory, selectedPlotId]);

  useEffect(() => {
    try {
      const clean = normalizePhone10(farmerPhone);
      if (clean.length === 10) {
        localStorage.setItem(PHONE_STORAGE_KEY, clean);
      } else {
        localStorage.removeItem(PHONE_STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
  }, [farmerPhone]);

  // Browser back/forward navigation support
  useEffect(() => {
    const onPopState = () => {
      const next = parseRoute(window.location.pathname, window.location.search);
      setRole(next.role);
      setRoutePhone(next.phoneParam);
      setRoutePlotId(next.plotParam);
      if (next.phoneParam) setFarmerPhone(next.phoneParam);
      if (next.farmerTab) setFarmerTab(next.farmerTab);
      if (next.adminTab) setAdminTab(next.adminTab);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateToRole = useCallback(
    (nextRole, opts = {}) => {
      const targetPhone = opts.phone ?? farmerPhone;
      const targetPlotId = opts.plotId ?? selectedPlotId;
      const nextUrl = buildPathForRole(nextRole, {
        phone: targetPhone,
        plotId: targetPlotId,
      });
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.pushState({}, "", nextUrl);
      }
      setRole(nextRole);
      setRoutePhone(normalizePhone10(targetPhone));
      setRoutePlotId(opts.plotId || "");
      if (nextRole === "farmer") {
        setFarmerTab(opts.farmerTab || "home");
      }
      if (nextRole === "admin" && opts.adminTab) {
        setAdminTab(opts.adminTab);
      }
    },
    [farmerPhone, selectedPlotId]
  );

  const handleChangeFarmerTab = useCallback(
    (nextTab) => {
      setFarmerTab(nextTab);
      if (role === "farmer") {
        const nextUrl = buildPathForRole("farmer", {
          phone: normalizePhone10(farmerPhone).length === 10 ? farmerPhone : "",
          farmerTab: nextTab,
        });
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.pushState({}, "", nextUrl);
        }
      }
    },
    [role, farmerPhone]
  );

  const handleChangeFarmerPhone = (tenDigits, targetTab = farmerTab) => {
    const clean = normalizePhone10(tenDigits);
    setFarmerPhone(clean);
    if (role === "farmer") {
      const nextUrl = buildPathForRole("farmer", {
        phone: clean.length === 10 ? clean : "",
        farmerTab: targetTab,
      });
      if (window.location.pathname + window.location.search !== nextUrl) {
        window.history.replaceState({}, "", nextUrl);
      }
    }
  };

  // Handle Farmer PWA root "/": if user has no phone saved, show onboarding/welcome cleanly
  const handleResetFarmerSession = useCallback(() => {
    stopVoicePlayback();
    setFarmerPhone("");
    setRoutePhone("");
    setFarmerTab("home");
    try {
      localStorage.removeItem(PHONE_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (role === "farmer" && window.location.pathname !== "/") {
      window.history.pushState({}, "", "/");
    }
  }, [role]);

  const selectedPlot =
    plots.find((p) => p.plot_id === selectedPlotId) || plots[0];

  const handleEvaluationComplete = (plotId, evaluation, dialect) => {
    setPlots((prev) =>
      prev.map((p) =>
        p.plot_id === plotId
          ? { ...p, dialect: dialect || p.dialect, evaluation }
          : p
      )
    );
  };

  const handlePlotCreated = (newPlot) => {
    setPlots((prev) => [newPlot, ...prev]);
    setClusterOffsets((prev) => {
      if (prev.some((c) => c.cluster_id === newPlot.cluster_id)) return prev;
      return [
        ...prev,
        {
          cluster_id: newPlot.cluster_id,
          district: newPlot.district,
          block: newPlot.village,
          delta_local: 0.0,
          consecutive_false_positives: 0,
          total_reports: 0,
          frost_confirmed_count: 0,
          estimated_savings_inr: 0,
          updated_at: new Date().toISOString(),
        },
      ];
    });
    setSelectedPlotId(newPlot.plot_id);
  };

  const applyClusterDeltaToPlots = (clusterId, newDelta) => {
    setPlots((prev) =>
      prev.map((p) =>
        p.cluster_id === clusterId && p.evaluation
          ? {
              ...p,
              evaluation: {
                ...p.evaluation,
                delta_local: newDelta,
                adjusted_t_min: Number(
                  ((p.evaluation.raw_t_min ?? 4) + newDelta).toFixed(2)
                ),
              },
            }
          : p
      )
    );
  };

  const handleFeedbackRecorded = ({ feedback, cluster_offset }) => {
    setFeedbackHistory((prev) => [feedback, ...prev]);
    setClusterOffsets((prev) =>
      prev.map((c) =>
        c.cluster_id === cluster_offset.cluster_id ? cluster_offset : c
      )
    );
    applyClusterDeltaToPlots(
      cluster_offset.cluster_id,
      cluster_offset.delta_local
    );
  };

  const handleAdjustClusterDelta = (clusterId, step) => {
    let nextDelta = 0;
    setClusterOffsets((prev) =>
      prev.map((c) => {
        if (c.cluster_id !== clusterId) return c;
        nextDelta =
          step === null
            ? 0
            : Number(
                Math.max(-2.0, Math.min(2.0, Number(c.delta_local || 0) + step)).toFixed(2)
              );
        return {
          ...c,
          delta_local: nextDelta,
          updated_at: new Date().toISOString(),
        };
      })
    );
    applyClusterDeltaToPlots(clusterId, nextDelta);
  };

  const handleTriageComplete = (record) => {
    setTriageHistory((prev) => [record, ...prev]);
  };

  return (
    <div
      className={
        role === "admin"
          ? "min-h-screen bg-slate-950 text-slate-100"
          : "min-h-screen bg-[#F4F6F5] text-[#1E293B]"
      }
    >
      <TopRoleBar
        role={role}
        isOnline={pwa.isOnline}
        canInstall={pwa.canInstall}
        isInstalled={pwa.isInstalled}
        onPromptInstall={pwa.promptInstall}
        showLogout={role === "farmer" && normalizePhone10(farmerPhone).length === 10}
        onLogout={handleResetFarmerSession}
      />

      <OfflineBanner isOnline={pwa.isOnline} />

      {role === "farmer" && (
        <FarmerMode
          plots={plots}
          clusterOffsets={clusterOffsets}
          selectedPlotId={selectedPlotId}
          onSelectPlot={setSelectedPlotId}
          farmerPhone={farmerPhone}
          onChangeFarmerPhone={handleChangeFarmerPhone}
          onResetFarmerSession={handleResetFarmerSession}
          activeTab={farmerTab}
          onChangeTab={handleChangeFarmerTab}
          onOpenLeafTriage={() => setLeafModalOpen(true)}
          onPlotCreated={handlePlotCreated}
        />
      )}

      {role === "verify" && (
        <MorningCheck
          plots={plots}
          clusterOffsets={clusterOffsets}
          routePhone={routePhone}
          routePlotId={routePlotId}
          selectedPlotId={selectedPlotId}
          farmerPhone={farmerPhone}
          onFeedbackRecorded={handleFeedbackRecorded}
        />
      )}

      {role === "admin" && (
        <AdminConsole
          plots={plots}
          clusterOffsets={clusterOffsets}
          feedbackHistory={feedbackHistory}
          triageHistory={triageHistory}
          selectedPlotId={selectedPlotId}
          onSelectPlot={setSelectedPlotId}
          activeTab={adminTab}
          onChangeTab={setAdminTab}
          onEvaluationComplete={handleEvaluationComplete}
          onPlotCreated={handlePlotCreated}
          onFeedbackRecorded={handleFeedbackRecorded}
          onAdjustClusterDelta={handleAdjustClusterDelta}
          onOpenLeafTriage={() => setLeafModalOpen(true)}
          onOpenMorningCheck={(phone) =>
            navigateToRole("verify", { phone })
          }
        />
      )}

      <InstallBanner
        show={
          role !== "verify" &&
          pwa.hasNativePrompt &&
          !pwa.isInstalled &&
          !installBannerDismissed
        }
        onInstall={pwa.promptInstall}
        onDismiss={() => setInstallBannerDismissed(true)}
      />

      <UpdateToast
        updateAvailable={pwa.updateAvailable}
        onApplyUpdate={pwa.applyUpdate}
      />

      <IosInstallModal
        isOpen={pwa.showIosGuide}
        onClose={() => pwa.setShowIosGuide(false)}
      />

      <LeafTriageModal
        isOpen={leafModalOpen}
        onClose={() => setLeafModalOpen(false)}
        defaultCrop={selectedPlot?.crop_type === "Tomato" ? "Tomato" : "Potato"}
        farmerPov={role === "farmer"}
        onTriageComplete={handleTriageComplete}
      />
    </div>
  );
}
