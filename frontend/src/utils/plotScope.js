import { normalizePhone10 } from "./routing.js";

const INDIVIDUAL_ACCESS_TYPES = new Set(["individual", "individual_multi_plot"]);

export function dedupePlotsById(plots = []) {
  const seen = new Set();
  const out = [];
  for (const plot of plots) {
    if (!plot) continue;
    const id = plot.plot_id;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    out.push(plot);
  }
  return out;
}

export function isIndividualFarmerPlot(plot, accounts = {}) {
  if (!plot) return false;

  if (plot.managed_by_sarpanch === true) return false;
  if (plot.managed_by_sarpanch === false) return true;

  const sourceRole = String(plot.source_role || "").toUpperCase();
  if (sourceRole === "FARMER") return true;
  if (sourceRole === "SARPANCH") return false;

  const registeredRole = String(plot.registered_by_role || "").toUpperCase();
  if (registeredRole === "FARMER") return true;

  const accessType = String(plot.access_type || "").toLowerCase();
  if (INDIVIDUAL_ACCESS_TYPES.has(accessType)) return true;

  const phone10 = normalizePhone10(plot.phone_number || plot.phone || "");
  if (phone10 && accounts && accounts[phone10]) {
    const acct = accounts[phone10];
    const acctAccess = String(acct.access_type || "").toLowerCase();
    if (acct.source_role === "FARMER" || INDIVIDUAL_ACCESS_TYPES.has(acctAccess)) {
      return true;
    }
  }

  return false;
}

export function isSarpanchManagedPlot(plot, sarpanchProfile = null, accounts = {}) {
  if (!plot) return false;

  // Never leak individual self-registered farmer plots into Sarpanch views.
  if (isIndividualFarmerPlot(plot, accounts)) return false;

  const sarpanchPhone10 = normalizePhone10(sarpanchProfile?.phone || "");
  const plotSarpanchPhone10 = normalizePhone10(plot.sarpanch_phone || "");

  const isExplicitSarpanch =
    plot.managed_by_sarpanch === true ||
    String(plot.source_role || "").toUpperCase() === "SARPANCH" ||
    String(plot.registered_by_role || "").toUpperCase() === "SARPANCH";

  if (isExplicitSarpanch) {
    if (sarpanchPhone10 && plotSarpanchPhone10) {
      return sarpanchPhone10 === plotSarpanchPhone10;
    }
    return true;
  }

  // Community shared plots created outside Farmer self-registration
  if (String(plot.access_type || "").toLowerCase() === "community_shared") {
    if (sarpanchPhone10 && plotSarpanchPhone10) {
      return sarpanchPhone10 === plotSarpanchPhone10;
    }
    return true;
  }

  // Unowned demo seed plots (no explicit owner metadata and not claimed by an individual account)
  const phone10 = normalizePhone10(plot.phone_number || plot.phone || "");
  if (phone10 && accounts && accounts[phone10]) {
    return false;
  }
  return true;
}

export function filterPlotsForSarpanch(plots = [], sarpanchProfile = null, accounts = {}) {
  const unique = dedupePlotsById(plots);
  const managed = unique.filter((p) => isSarpanchManagedPlot(p, sarpanchProfile, accounts));

  if (!sarpanchProfile?.district && !sarpanchProfile?.village) {
    return managed;
  }

  const targetCluster =
    sarpanchProfile.district && sarpanchProfile.village
      ? `${sarpanchProfile.district.toLowerCase().replace(/\s+/g, "-")}-${sarpanchProfile.village
          .toLowerCase()
          .replace(/\s+/g, "-")}`
      : "";

  const districtLower = (sarpanchProfile.district || "").toLowerCase();
  const sarpanchPhone10 = normalizePhone10(sarpanchProfile.phone || "");

  // If this Sarpanch has explicitly registered their own farmers, scope strictly to those + matching cluster community plots
  return managed.filter((p) => {
    const plotSarpanchPhone10 = normalizePhone10(p.sarpanch_phone || "");
    if (sarpanchPhone10 && plotSarpanchPhone10) {
      return sarpanchPhone10 === plotSarpanchPhone10;
    }
    if (targetCluster && p.cluster_id === targetCluster) return true;
    if (districtLower && p.district?.toLowerCase() === districtLower) return true;
    return false;
  });
}

export function filterPlotsForFarmer(plots = [], phone = "") {
  const cleanPhone = normalizePhone10(phone);
  if (cleanPhone.length !== 10) return [];
  return dedupePlotsById(plots).filter(
    (p) => normalizePhone10(p.phone_number || p.phone || "") === cleanPhone
  );
}

export function filterFeedbackForPlots(feedbackHistory = [], scopedPlots = []) {
  const allowedIds = new Set(scopedPlots.map((p) => p.plot_id));
  return feedbackHistory.filter((fb) => fb && allowedIds.has(fb.plot_id));
}
