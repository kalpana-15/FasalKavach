export function normalizePhone10(raw = "") {
  const digits = String(raw).replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function formatPhoneE164(raw = "") {
  const ten = normalizePhone10(raw);
  return ten ? `+91${ten}` : "";
}

export function resolvePortRole() {
  const envRole = (import.meta.env.VITE_APP_ROLE || "").toLowerCase();
  if (envRole === "farmer" || envRole === "verify" || envRole === "admin") {
    return envRole;
  }
  if (typeof window !== "undefined") {
    const port = window.location.port;
    if (port === "5174") return "verify";
    if (port === "5175") return "admin";
  }
  return "farmer";
}

export function parseRoute(pathname = "/", search = "") {
  const fixedRole = resolvePortRole();
  const cleanPath = (pathname || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search || "");

  if (fixedRole === "admin") {
    return {
      role: "admin",
      phoneParam: "",
      plotParam: params.get("plot") || "",
      adminTab: params.get("tab") || "map",
      action: params.get("action") || "",
    };
  }

  if (fixedRole === "verify") {
    return {
      role: "verify",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: params.get("plot") || "",
      adminTab: "map",
      action: "",
    };
  }

  // Farmer app (port 5173)
  if (cleanPath === "/register" || cleanPath.startsWith("/register/")) {
    return {
      role: "farmer",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: "",
      farmerTab: "add",
      action: "",
    };
  }

  const phoneMatch = cleanPath.match(/^\/f\/([^/]+)$/);
  if (phoneMatch) {
    return {
      role: "farmer",
      phoneParam: normalizePhone10(decodeURIComponent(phoneMatch[1])),
      plotParam: params.get("plot") || "",
      farmerTab: "home",
      action: params.get("action") || "",
    };
  }

  const viewParam = params.get("view");
  return {
    role: "farmer",
    phoneParam: normalizePhone10(params.get("phone") || ""),
    plotParam: params.get("plot") || "",
    farmerTab: viewParam === "onboard" ? "add" : "home",
    action: params.get("action") || "",
  };
}

export function buildPathForRole(role, { phone = "", plotId = "", farmerTab = "home" } = {}) {
  if (role === "admin") return "/";
  if (role === "verify") {
    const ten = normalizePhone10(phone);
    if (ten) return `/?phone=${encodeURIComponent(ten)}`;
    if (plotId) return `/?plot=${encodeURIComponent(plotId)}`;
    return "/";
  }
  const ten = normalizePhone10(phone);
  if (farmerTab === "add") {
    return ten ? `/register?phone=${encodeURIComponent(ten)}` : "/register";
  }
  return ten ? `/f/${encodeURIComponent(ten)}` : "/";
}

export function getVerifyExternalUrl(phone = "") {
  const ten = normalizePhone10(phone);
  const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
  const protocol = typeof window !== "undefined" ? window.location.protocol : "http:";
  return ten
    ? `${protocol}//${host}:5174/?phone=${encodeURIComponent(ten)}`
    : `${protocol}//${host}:5174/`;
}
