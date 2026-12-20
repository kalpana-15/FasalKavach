import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
  INITIAL_CLUSTER_OFFSETS,
  INITIAL_FEEDBACK_HISTORY,
  INITIAL_MOCK_PLOTS,
} from "./data/mockPlots";
import SplashScreen from "./components/onboarding/SplashScreen";
import FarmerAccessScreen from "./components/onboarding/FarmerAccessScreen";
import PhoneLoginScreen from "./components/onboarding/PhoneLoginScreen";
import FarmerDashboard from "./components/farmer/FarmerDashboard";
import TopRoleBar from "./components/TopRoleBar";

import FarmerRegisterFlow from "./components/onboarding/FarmerRegisterFlow";
import SarpanchRegisterFlow from "./components/onboarding/SarpanchRegisterFlow";
const SarpanchDashboard = lazy(() => import("./components/sarpanch/SarpanchDashboard"));
const MorningCheck = lazy(() => import("./components/morning/MorningCheck"));
const AdminConsole = lazy(() => import("./components/admin/AdminConsole"));
const LeafTriageModal = lazy(() => import("./components/LeafTriageModal"));
import {
  InstallBanner,
  IosInstallModal,
  OfflineBanner,
  UpdateToast,
} from "./components/PWAChrome";
import { usePWA } from "./pwa/usePWA";
import { clearAuthToken, deletePlot, fetchDashboardState, updatePlot } from "./services/api";
import { normalizePhone10, parseRoute } from "./utils/routing";
import { dedupePlotsById, filterPlotsForSarpanch } from "./utils/plotScope";
import { stopVoicePlayback } from "./utils/voice";

const STORAGE_KEY = "fasalkavach_pwa_state_v2";
const ACCOUNTS_KEY = "fasalkavach_accounts_v1";
const SARPANCH_KEY = "fasalkavach_sarpanch_v1";
const PHONE_KEY = "fasalkavach_farmer_phone_v4";
const RECENT_PHONES_KEY = "fasalkavach_recent_phones_v1";
const CHECKLIST_KEY = "fasalkavach_checklist_v1";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

class ChunkErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Error handled by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FBF9] px-6 text-center gap-4">
          <p className="text-base font-bold text-[#0F2E1A]">
            A new version of FasalKavach was deployed.
          </p>
          <p className="text-sm text-[#475569] max-w-sm">
            Please refresh once to load the latest registration form and dashboard updates.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-5 rounded-xl bg-[#0F5E2E] text-white text-sm font-bold shadow-sm hover:bg-[#14532D] transition"
          >
            Refresh App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const initialRoute = parseRoute(window.location.pathname, window.location.search);
  const persisted = loadJson(STORAGE_KEY, null);

  const [screen, setScreen] = useState(initialRoute.screen);
  const [routePhone, setRoutePhone] = useState(initialRoute.phoneParam);
  const [routePlotId, setRoutePlotId] = useState(initialRoute.plotParam);

  const [plots, setPlots] = useState(() =>
    Array.isArray(persisted?.plots) && persisted.plots.length > 0
      ? dedupePlotsById(persisted.plots)
      : INITIAL_MOCK_PLOTS
  );
  const [clusterOffsets, setClusterOffsets] = useState(
    () => persisted?.clusterOffsets || INITIAL_CLUSTER_OFFSETS
  );
  const [feedbackHistory, setFeedbackHistory] = useState(
    () => persisted?.feedbackHistory || INITIAL_FEEDBACK_HISTORY
  );
  const [selectedPlotId, setSelectedPlotId] = useState(
    () => persisted?.selectedPlotId || INITIAL_MOCK_PLOTS[0].plot_id
  );
  const [accounts, setAccounts] = useState(() => loadJson(ACCOUNTS_KEY, {}));
  const [checklistsByPlot, setChecklistsByPlot] = useState(() =>
    loadJson(CHECKLIST_KEY, {
      "plot-nalanda-01": {
        irrigation_before_7pm: true,
        skipped_urea_today: true,
        protected_nursery: false,
      },
    })
  );
  const [sarpanchProfile, setSarpanchProfile] = useState(() =>
    loadJson(SARPANCH_KEY, null)
  );
  const [adminTab, setAdminTab] = useState("map");
  const [triageHistory, setTriageHistory] = useState([]);
  const [farmerPhone, setFarmerPhone] = useState(() => {
    if (initialRoute.phoneParam) return initialRoute.phoneParam;
    try {
      return normalizePhone10(localStorage.getItem(PHONE_KEY) || "");
    } catch {
      return "";
    }
  });
  const [recentPhones, setRecentPhones] = useState(() => {
    const saved = loadJson(RECENT_PHONES_KEY, []);
    const list = Array.isArray(saved) ? saved.map(normalizePhone10).filter((p) => p.length === 10) : [];
    const current = normalizePhone10(initialRoute.phoneParam || "");
    if (current.length === 10 && !list.includes(current)) {
      return [current, ...list].slice(0, 3);
    }
    return list;
  });

  const [leafModalOpen, setLeafModalOpen] = useState(false);
  const [installBannerDismissed, setInstallBannerDismissed] = useState(false);
  const pwa = usePWA();

  const syncFromBackend = useCallback(async () => {
    const remote = await fetchDashboardState();
    if (!remote || !Array.isArray(remote.plots) || remote.plots.length === 0) return;
    setPlots((prev) => {
      const remoteIds = new Set(remote.plots.map((p) => p.plot_id));
      const localUnsynced = prev.filter((p) => !remoteIds.has(p.plot_id) && String(p.plot_id).startsWith("plot-local-"));
      return dedupePlotsById([...localUnsynced, ...remote.plots]);
    });
    if (Array.isArray(remote.cluster_offsets) && remote.cluster_offsets.length > 0) {
      setClusterOffsets(remote.cluster_offsets);
    }
    if (Array.isArray(remote.feedback_history)) {
      setFeedbackHistory(remote.feedback_history);
    }
  }, []);

  useEffect(() => {
    if (pwa.isOnline) {
      syncFromBackend();
    }
  }, [pwa.isOnline, syncFromBackend]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ plots, clusterOffsets, feedbackHistory, selectedPlotId })
      );
    } catch {
      // Ignore quota errors
    }
  }, [plots, clusterOffsets, feedbackHistory, selectedPlotId]);

  useEffect(() => {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch {
      // ignore
    }
  }, [accounts]);

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(checklistsByPlot));
    } catch {
      // ignore
    }
  }, [checklistsByPlot]);

  const handleToggleChecklistItem = useCallback((plotId, itemId) => {
    setChecklistsByPlot((prev) => {
      const curr = prev[plotId] || {};
      return {
        ...prev,
        [plotId]: {
          ...curr,
          [itemId]: !curr[itemId],
        },
      };
    });
  }, []);

  useEffect(() => {
    try {
      if (sarpanchProfile) {
        localStorage.setItem(SARPANCH_KEY, JSON.stringify(sarpanchProfile));
      }
    } catch {
      // ignore
    }
  }, [sarpanchProfile]);

  useEffect(() => {
    try {
      const clean = normalizePhone10(farmerPhone);
      if (clean.length === 10) {
        localStorage.setItem(PHONE_KEY, clean);
        setRecentPhones((prev) => {
          const next = [clean, ...prev.filter((p) => p !== clean)].slice(0, 3);
          return next;
        });
      } else {
        localStorage.removeItem(PHONE_KEY);
      }
    } catch {
      // ignore
    }
  }, [farmerPhone]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_PHONES_KEY, JSON.stringify(recentPhones));
    } catch {
      // ignore
    }
  }, [recentPhones]);

  const rememberPhone = useCallback((tenPhone) => {
    const clean = normalizePhone10(tenPhone);
    if (clean.length !== 10) return;
    setRecentPhones((prev) => [clean, ...prev.filter((p) => p !== clean)].slice(0, 3));
  }, []);

  const forgetRememberedPhone = useCallback((tenPhone) => {
    const clean = normalizePhone10(tenPhone);
    setRecentPhones((prev) => prev.filter((p) => p !== clean));
  }, []);

  const rememberedAccounts = recentPhones
    .map((ten) => {
      const matched = plots.filter((p) => normalizePhone10(p.phone_number) === ten);
      if (matched.length === 0) return null;
      const acct = accounts[ten];
      return {
        phone: ten,
        farmerName: acct?.full_name || matched[0].farmer_name || "Farmer",
        village: matched[0].village || "",
        plotCount: matched.length,
      };
    })
    .filter(Boolean);

  const navigate = useCallback((nextPath, nextScreen, opts = {}) => {
    stopVoicePlayback();
    if (window.location.pathname + window.location.search !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setScreen(nextScreen);
    if (opts.phone !== undefined) setRoutePhone(normalizePhone10(opts.phone));
    if (opts.plotId !== undefined) setRoutePlotId(opts.plotId);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      stopVoicePlayback();
      const next = parseRoute(window.location.pathname, window.location.search);
      setScreen(next.screen);
      setRoutePhone(next.phoneParam);
      setRoutePlotId(next.plotParam);
      if (next.phoneParam) setFarmerPhone(next.phoneParam);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const addPlotsToState = useCallback((newPlots) => {
    const list = Array.isArray(newPlots) ? newPlots : [newPlots];
    setPlots((prev) => dedupePlotsById([...list, ...prev]));
    setClusterOffsets((prev) => {
      const next = [...prev];
      list.forEach((np) => {
        if (!next.some((c) => c.cluster_id === np.cluster_id)) {
          next.push({
            cluster_id: np.cluster_id,
            district: np.district,
            block: np.village,
            delta_local: 0.0,
            consecutive_false_positives: 0,
            total_reports: 0,
            frost_confirmed_count: 0,
            estimated_savings_inr: 0,
            updated_at: new Date().toISOString(),
          });
        }
      });
      return next;
    });
    if (list[0]?.plot_id) {
      setSelectedPlotId(list[0].plot_id);
    }
  }, []);

  const handleEvaluationComplete = (plotId, evaluation, dialect) => {
    setPlots((prev) =>
      prev.map((p) =>
        p.plot_id === plotId ? { ...p, dialect: dialect || p.dialect, evaluation } : p
      )
    );
  };

  const handleUpdatePlotDialect = (plotId, nextDialect) => {
    setPlots((prev) =>
      prev.map((p) => (p.plot_id === plotId ? { ...p, dialect: nextDialect } : p))
    );
  };

  const handlePlotUpdated = useCallback(
    async (plotId, updates) => {
      const res = await updatePlot(plotId, updates, plots, clusterOffsets);
      if (res?.plot) {
        setPlots((prev) =>
          prev.map((p) => (p.plot_id === plotId ? { ...p, ...res.plot } : p))
        );
      }
      return res;
    },
    [plots, clusterOffsets]
  );

  const handlePlotDeleted = useCallback(
    async (plotId) => {
      await deletePlot(plotId);
      setPlots((prev) => {
        const next = prev.filter((p) => p.plot_id !== plotId);
        if (selectedPlotId === plotId) {
          setSelectedPlotId(next[0]?.plot_id || "");
        }
        return next;
      });
    },
    [selectedPlotId]
  );

  const handleFeedbackRecorded = ({ feedback, cluster_offset }) => {
    setFeedbackHistory((prev) => [feedback, ...prev]);
    setClusterOffsets((prev) =>
      prev.map((c) =>
        c.cluster_id === cluster_offset.cluster_id ? cluster_offset : c
      )
    );
    setPlots((prev) =>
      prev.map((p) =>
        p.cluster_id === cluster_offset.cluster_id && p.evaluation
          ? {
              ...p,
              evaluation: {
                ...p.evaluation,
                delta_local: cluster_offset.delta_local,
                adjusted_t_min: Number(
                  ((p.evaluation.raw_t_min ?? 4) + cluster_offset.delta_local).toFixed(2)
                ),
              },
            }
          : p
      )
    );
  };

  const activePhone = routePhone || farmerPhone;
  const activeAccountMeta = accounts[normalizePhone10(activePhone)] || null;
  const sarpanchPlots = filterPlotsForSarpanch(plots, sarpanchProfile, accounts);
  const selectedPlot = plots.find((p) => p.plot_id === selectedPlotId) || plots[0];

  return (
    <div className="min-h-screen bg-[#F8FBF9] text-[#0F2E1A] overflow-x-clip">
      <OfflineBanner isOnline={pwa.isOnline} />

      <ChunkErrorBoundary>
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-[#F8FBF9] text-sm font-bold text-[#0F5E2E]">
            Loading FasalKavach...
          </div>
        }
      >

      {screen === "splash" && (
        <SplashScreen
          onSelectFarmer={() => navigate("/farmer-access", "farmer-access")}
          onSelectSarpanch={() => navigate("/sarpanch/register", "sarpanch-register")}
          onOpenSarpanchDashboard={() =>
            navigate("/sarpanch/dashboard", "sarpanch-dashboard")
          }
        />
      )}

      {screen === "farmer-access" && (
        <FarmerAccessScreen
          onBack={() => navigate("/", "splash")}
          onNewFarmer={() => navigate("/register", "farmer-register")}
          onAlreadyRegistered={() => navigate("/login", "login")}
          rememberedAccounts={rememberedAccounts}
          onQuickContinue={(tenPhone) => {
            rememberPhone(tenPhone);
            setFarmerPhone(tenPhone);
            navigate(`/f/${tenPhone}`, "farmer-dashboard", { phone: tenPhone });
          }}
          isOnline={pwa.isOnline}
          canInstall={pwa.canInstall}
          isInstalled={pwa.isInstalled}
          onPromptInstall={pwa.promptInstall}
        />
      )}

      {screen === "login" && (
        <PhoneLoginScreen
          plots={plots}
          initialPhone={farmerPhone}
          rememberedAccounts={rememberedAccounts}
          onForgetPhone={forgetRememberedPhone}
          onBack={() => navigate("/farmer-access", "farmer-access")}
          onLoginSuccess={(tenPhone) => {
            rememberPhone(tenPhone);
            setFarmerPhone(tenPhone);
            syncFromBackend();
            navigate(`/f/${tenPhone}`, "farmer-dashboard", { phone: tenPhone });
          }}
          onGoRegister={(prefillPhone) =>
            navigate(
              prefillPhone ? `/register?phone=${prefillPhone}` : "/register",
              "farmer-register",
              { phone: prefillPhone }
            )
          }
          isOnline={pwa.isOnline}
        />
      )}

      {screen === "farmer-register" && (
        <FarmerRegisterFlow
          initialPhone={routePhone || farmerPhone}
          allPlots={plots}
          clusterOffsets={clusterOffsets}
          onBack={() => navigate("/farmer-access", "farmer-access")}
          onAccountCreated={({ phone, account, createdPlots }) => {
            addPlotsToState(createdPlots);
            setAccounts((prev) => ({ ...prev, [phone]: account }));
            rememberPhone(phone);
            setFarmerPhone(phone);
            navigate(`/f/${phone}`, "farmer-dashboard", { phone });
          }}
          isOnline={pwa.isOnline}
        />
      )}

      {screen === "farmer-dashboard" && (
        <FarmerDashboard
          plots={plots}
          clusterOffsets={clusterOffsets}
          farmerPhone={activePhone}
          accountMeta={activeAccountMeta}
          selectedPlotId={selectedPlotId}
          onSelectPlot={setSelectedPlotId}
          checklistsByPlot={checklistsByPlot}
          onToggleChecklistItem={handleToggleChecklistItem}
          onUpdatePlotDialect={handleUpdatePlotDialect}
          onAddMorePlots={() =>
            navigate(
              activePhone ? `/register?phone=${activePhone}` : "/register",
              "farmer-register",
              { phone: activePhone }
            )
          }
          onOpenLeafTriage={() => setLeafModalOpen(true)}
          onPlotUpdated={handlePlotUpdated}
          onPlotDeleted={handlePlotDeleted}
          onFeedbackRecorded={handleFeedbackRecorded}
          onLogout={() => {
            clearAuthToken();
            setFarmerPhone("");
            navigate("/", "splash", { phone: "" });
          }}
          isOnline={pwa.isOnline}
          canInstall={pwa.canInstall}
          isInstalled={pwa.isInstalled}
          onPromptInstall={pwa.promptInstall}
        />
      )}

      {screen === "sarpanch-register" && (
        <SarpanchRegisterFlow
          allPlots={plots}
          clusterOffsets={clusterOffsets}
          onBack={() => navigate("/", "splash")}
          onSarpanchCreated={({ sarpanch, createdPlots }) => {
            addPlotsToState(createdPlots);
            setSarpanchProfile(sarpanch);
            syncFromBackend();
            navigate("/sarpanch/dashboard", "sarpanch-dashboard");
          }}
          isOnline={pwa.isOnline}
        />
      )}

      {screen === "sarpanch-dashboard" && (
        <SarpanchDashboard
          plots={sarpanchPlots}
          clusterOffsets={clusterOffsets}
          feedbackHistory={feedbackHistory}
          checklistsByPlot={checklistsByPlot}
          accounts={accounts}
          sarpanchProfile={sarpanchProfile}
          selectedPlotId={selectedPlotId}
          onSelectPlot={setSelectedPlotId}
          onEvaluationComplete={handleEvaluationComplete}
          onPlotCreated={addPlotsToState}
          onPlotUpdated={handlePlotUpdated}
          onPlotDeleted={handlePlotDeleted}
          onLogout={() => {
            clearAuthToken();
            navigate("/", "splash");
          }}
          isOnline={pwa.isOnline}
        />
      )}

      {screen === "verify" && (
        <MorningCheck
          plots={plots}
          clusterOffsets={clusterOffsets}
          routePhone={routePhone}
          routePlotId={routePlotId}
          selectedPlotId={selectedPlotId}
          farmerPhone={farmerPhone}
          onFeedbackRecorded={handleFeedbackRecorded}
          isOnline={pwa.isOnline}
        />
      )}

      {screen === "admin" && (
        <>
          <TopRoleBar
            role="admin"
            isOnline={pwa.isOnline}
            canInstall={pwa.canInstall}
            isInstalled={pwa.isInstalled}
            onPromptInstall={pwa.promptInstall}
            showLogout
            onLogout={() => {
              clearAuthToken();
              navigate("/", "splash");
            }}
          />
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
            onPlotCreated={addPlotsToState}
            onPlotUpdated={handlePlotUpdated}
            onPlotDeleted={handlePlotDeleted}
            onFeedbackRecorded={handleFeedbackRecorded}
            onAdjustClusterDelta={(clusterId, deltaLocal) =>
              setClusterOffsets((prev) =>
                prev.map((c) =>
                  c.cluster_id === clusterId ? { ...c, delta_local: deltaLocal } : c
                )
              )
            }
            onOpenLeafTriage={() => setLeafModalOpen(true)}
            onOpenMorningCheck={(plotId, phone) => {
              navigate(`/verify?plot=${plotId}`, "verify", {
                plot: plotId,
                phone: normalizePhone10(phone || ""),
              });
            }}
          />
        </>
      )}

      <InstallBanner
        show={
          screen !== "verify" &&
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

      {leafModalOpen && (
        <LeafTriageModal
          isOpen={leafModalOpen}
          onClose={() => setLeafModalOpen(false)}
          defaultCrop={selectedPlot?.crop_type || "Potato"}
          defaultDialect={selectedPlot?.dialect || "hindi"}
          farmerPov={screen !== "admin"}
          onTriageComplete={(item) => setTriageHistory((prev) => [item, ...prev])}
        />
      )}
      </Suspense>
      </ChunkErrorBoundary>
    </div>
  );
}
