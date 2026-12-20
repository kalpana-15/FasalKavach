export function normalizePhone10(raw = "") {
  const digits = String(raw).replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function formatPhoneE164(raw = "") {
  const ten = normalizePhone10(raw);
  return ten ? `+91${ten}` : "";
}

export function formatDisplayPhone(raw = "") {
  const ten = normalizePhone10(raw);
  if (ten.length !== 10) return raw || "";
  return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
}

export function getVerifyExternalUrl(phone = "") {
  const clean = normalizePhone10(phone);
  if (typeof window !== "undefined" && window.location.port === "5175") {
    return clean ? `http://localhost:5174/?phone=${clean}` : "http://localhost:5174/";
  }
  return clean ? `/verify?phone=${clean}` : "/verify";
}

export function parseRoute(pathname = "/", search = "") {
  const cleanPath = (pathname || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search || "");

  // Support dedicated Verify port 5174 and Admin port 5175 if opened directly
  if (typeof window !== "undefined" && window.location.port === "5174") {
    return {
      screen: "verify",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: params.get("plot") || "",
    };
  }
  if (typeof window !== "undefined" && window.location.port === "5175") {
    return { screen: "admin", phoneParam: "", plotParam: "" };
  }
  if (cleanPath === "/admin") {
    return { screen: "admin", phoneParam: "", plotParam: "" };
  }

  // Fallback query/hash shortcuts so deep links work even without host SPA rewrites
  const rawHash =
    typeof window !== "undefined" ? (window.location.hash || "").toLowerCase() : "";
  const screenParam = (params.get("screen") || "").toLowerCase();
  if (params.has("admin") || screenParam === "admin" || rawHash === "#admin" || rawHash === "#/admin") {
    return { screen: "admin", phoneParam: "", plotParam: "" };
  }
  if (params.has("login") || screenParam === "login" || rawHash === "#login" || rawHash === "#/login") {
    return { screen: "login", phoneParam: normalizePhone10(params.get("phone") || ""), plotParam: "" };
  }
  if (params.has("register") || screenParam === "register" || rawHash === "#register" || rawHash === "#/register") {
    return { screen: "farmer-register", phoneParam: normalizePhone10(params.get("phone") || ""), plotParam: "" };
  }
  if (params.has("sarpanch") || screenParam === "sarpanch" || rawHash === "#sarpanch" || rawHash === "#/sarpanch") {
    return { screen: "sarpanch-dashboard", phoneParam: "", plotParam: "" };
  }

  if (cleanPath === "/farmer-access") {
    return { screen: "farmer-access", phoneParam: "", plotParam: "" };
  }
  if (cleanPath === "/login") {
    return { screen: "login", phoneParam: "", plotParam: "" };
  }
  if (cleanPath === "/register") {
    return {
      screen: "farmer-register",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: "",
    };
  }
  if (cleanPath === "/farmer/dashboard") {
    return {
      screen: "farmer-dashboard",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: params.get("plot") || "",
    };
  }
  const phoneMatch = cleanPath.match(/^\/f\/([^/]+)$/);
  if (phoneMatch) {
    return {
      screen: "farmer-dashboard",
      phoneParam: normalizePhone10(decodeURIComponent(phoneMatch[1])),
      plotParam: params.get("plot") || "",
    };
  }
  if (cleanPath === "/sarpanch/register") {
    return { screen: "sarpanch-register", phoneParam: "", plotParam: "" };
  }
  if (cleanPath === "/sarpanch/dashboard") {
    return { screen: "sarpanch-dashboard", phoneParam: "", plotParam: "" };
  }
  if (cleanPath === "/verify") {
    return {
      screen: "verify",
      phoneParam: normalizePhone10(params.get("phone") || ""),
      plotParam: params.get("plot") || "",
    };
  }

  return { screen: "splash", phoneParam: "", plotParam: "" };
}
