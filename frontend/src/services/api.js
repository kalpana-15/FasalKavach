import blockCentroids from "../data/blockCentroids.json";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

const CROP_HI = {
  Potato: "आलू",
  Mustard: "सरसों",
  Tomato: "टमाटर",
  Peas: "मटर",
};

const CROP_VALUE_PER_ACRE_INR = {
  Potato: 65000,
  Tomato: 85000,
  Peas: 45000,
  Mustard: 28000,
};

const OFFLINE_ADVISORY_CACHE_KEY = "fasalkavach_offline_advisories_v1";
const AUTH_TOKEN_KEY = "fasalkavach_auth_token_v1";

export function getAuthToken() {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setAuthToken(token) {
  if (typeof localStorage === "undefined") return;
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken() {
  setAuthToken("");
}

export function saveOfflineAdvisoryCache(plotId, evaluation, advisoryBundle) {
  if (!plotId || typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(OFFLINE_ADVISORY_CACHE_KEY);
    const cache = raw ? JSON.parse(raw) : {};
    cache[plotId] = {
      evaluation,
      advisoryBundle,
      cachedAt: new Date().toISOString(),
    };
    localStorage.setItem(OFFLINE_ADVISORY_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors on low-end devices
  }
}

export function loadOfflineAdvisoryCache(plotId) {
  if (!plotId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(OFFLINE_ADVISORY_CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw);
    return cache?.[plotId] || null;
  } catch {
    return null;
  }
}

function calculateDewPoint(tempC, rhPct) {
  const rh = Math.max(5, Math.min(100, rhPct));
  const a = 17.27;
  const b = 237.7;
  const alpha = (a * tempC) / (b + tempC) + Math.log(rh / 100);
  return Number(((b * alpha) / (a - alpha)).toFixed(2));
}

async function tryFetchBackend(path, options = {}, timeoutMs = 12000) {
  const base = API_BASE_URL || (import.meta.env.DEV ? "" : null);
  if (base === null) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const token = getAuthToken();
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`${base}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function requestOtp(phoneNumber) {
  const cleanDigits = String(phoneNumber || "").replace(/\D/g, "");
  const e164 = cleanDigits.length === 10 ? `+91${cleanDigits}` : `+${cleanDigits}`;
  const isBrowserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (!API_BASE_URL && !import.meta.env.DEV) {
    return {
      sent: true,
      phone_number: e164,
      delivery_channel: "offline_demo",
      source: "offline",
    };
  }
  const remote = await tryFetchBackend("/api/auth/request-otp", {
    method: "POST",
    body: JSON.stringify({ phone_number: e164 }),
  });
  if (remote?.sent) return { ...remote, source: "backend" };
  if (isBrowserOffline || !API_BASE_URL) {
    return {
      sent: true,
      phone_number: e164,
      delivery_channel: "offline_demo",
      source: "offline",
    };
  }
  return {
    sent: false,
    phone_number: e164,
    error: "Could not send OTP SMS right now. Please check connection and retry.",
    source: "error",
  };
}

export async function verifyOtp(phoneNumber, otp, name = "") {
  const cleanDigits = String(phoneNumber || "").replace(/\D/g, "");
  const e164 = cleanDigits.length === 10 ? `+91${cleanDigits}` : `+${cleanDigits}`;
  const remote = await tryFetchBackend("/api/auth/verify-otp", {
    method: "POST",
    body: JSON.stringify({ phone_number: e164, otp: String(otp || "").trim(), name }),
  });
  if (remote?.token) {
    setAuthToken(remote.token);
    return { ...remote, source: "backend" };
  }
  return null;
}

export async function fetchDashboardState() {
  const remote = await tryFetchBackend("/api/plots", { method: "GET" });
  if (remote && Array.isArray(remote.plots)) {
    return remote;
  }
  return null;
}

export async function lookupPinCode(pin) {
  const cleanPin = String(pin || "").trim();
  const exactCentroid = blockCentroids.pinLookup[cleanPin];

  // Try live India Postal PIN + Nominatim geocoding first
  if (/^\d{6}$/.test(cleanPin)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const postalRes = await fetch(
        `https://api.postalpincode.in/pincode/${cleanPin}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (postalRes.ok) {
        const postalJson = await postalRes.json();
        const postOffices = postalJson?.[0]?.PostOffice;
        if (Array.isArray(postOffices) && postOffices.length > 0) {
          const po = postOffices[0];
          const district = po.District || exactCentroid?.district || "Nalanda";
          const village = po.Block && po.Block !== "NA" ? po.Block : po.Name;
          const state = po.State || "Bihar";

          // If exact local centroid exists, use crisp coordinates; else try Nominatim
          if (exactCentroid) {
            return {
              pin_code: cleanPin,
              village,
              district,
              state,
              latitude: exactCentroid.latitude,
              longitude: exactCentroid.longitude,
              source: "postal-api+centroid",
              isFallback: false,
            };
          }

          try {
            const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
              `${village}, ${district}, ${state}, India`
            )}`;
            const nomRes = await fetch(nomUrl);
            if (nomRes.ok) {
              const nomData = await nomRes.json();
              if (nomData?.[0]?.lat && nomData?.[0]?.lon) {
                return {
                  pin_code: cleanPin,
                  village,
                  district,
                  state,
                  latitude: Number(parseFloat(nomData[0].lat).toFixed(4)),
                  longitude: Number(parseFloat(nomData[0].lon).toFixed(4)),
                  source: "postal-api+nominatim",
                  isFallback: false,
                };
              }
            }
          } catch {
            // Fall through to centroid fallback
          }
        }
      }
    } catch {
      // Offline or rate-limited -> fall back cleanly
    }
  }

  if (exactCentroid) {
    return {
      pin_code: cleanPin,
      ...exactCentroid,
      source: "local-centroid-table",
      isFallback: true,
    };
  }

  const prefix = cleanPin.slice(0, 3);
  const prefixCentroid = blockCentroids.prefixCentroids[prefix];
  if (prefixCentroid) {
    return {
      pin_code: cleanPin,
      ...prefixCentroid,
      source: "prefix-centroid-fallback",
      isFallback: true,
    };
  }

  return {
    pin_code: cleanPin || "801302",
    village: "Unmapped Rural Block",
    district: "Nalanda",
    state: "Bihar",
    latitude: 25.3182,
    longitude: 85.2804,
    source: "default-block-centroid",
    isFallback: true,
  };
}

export function buildLocalDualAdvisory(plot, evaluation) {
  const firstName = (plot.farmer_name || "किसान भाई").split(" ")[0];
  const crop = plot.crop_type || "Potato";
  const cropHi = CROP_HI[crop] || crop;
  const stage = plot.growth_stage || "Tuber/Pod";
  const district = plot.district || "Nalanda";
  const village = plot.village || "Hilsa";
  const dialect = (plot.dialect || "hindi").toLowerCase();

  const risk = evaluation.risk_level || "SAFE";
  const tMin = evaluation.adjusted_t_min;
  const dewPt = evaluation.dew_point;
  const wind = evaluation.wind_speed_kmh;
  const fogHrs = evaluation.consecutive_fog_hours;
  const blightCo = Boolean(evaluation.blight_co_risk);

  const cautionHi = blightCo
    ? " कल सुबह कोहरा रहने पर यूरिया या अतिरिक्त छिड़काव बिल्कुल न करें।"
    : "";
  const cautionEn = blightCo
    ? " Also avoid morning urea or excess spraying if dense fog persists."
    : "";

  let display_text = "";
  let polly_script = "";

  if (risk === "CRITICAL_FROST") {
    if (dialect === "bhojpuri") {
      display_text = `प्रणाम ${firstName} जी! आज रात 3 बजे के आसपास ${village} (${district}) में रउआ ${cropHi} (${stage}) के खेत में पाला (ओस बिंदु ${dewPt}°C, हवा ${wind} km/h) पड़े के खतरा बा। फसल बचावे खातिर आज साँझ 7 बजे से पहिले हल्की सिंचाई जरूर कर दीं।${
        blightCo ? " बिहाने कोहरा रहे त यूरिया मत छींटीं।" : ""
      }`;
    } else if (dialect === "maithili") {
      display_text = `प्रणाम ${firstName} जी! आइ राति 3 बजे लगभग ${village} (${district}) मे अहाँक ${cropHi} (${stage}) खेत मे पाला (ओस बिंदु ${dewPt}°C, हवा ${wind} km/h) गिरबाक संभावना अछि। फसल बचएबाक लेल आइ सांझ 7 बजे सं पहिने हल्का पटवन अवश्य कऽ दिअ।${
        blightCo ? " भोर मे कुहेस रहला पर यूरिया नहि छीटब।" : ""
      }`;
    } else if (dialect === "english") {
      display_text = `Namaste ${firstName} ji. Ground frost is likely around 3 AM tonight in ${village} (${district}) for your ${crop} (${stage}) plot (Adj Min ${tMin}°C, Dew Pt ${dewPt}°C, Wind ${wind} km/h). Apply light evening irrigation before 7:00 PM today to protect the crop.${cautionEn}`;
    } else {
      display_text = `नमस्ते ${firstName} जी। आज रात 3 बजे के आसपास ${village} (${district}) में आपके ${cropHi} (${stage}) के खेत में पाला पड़ने की संभावना है (ओस बिंदु ${dewPt}°C, हवा ${wind} km/h)। फसल को बचाने के लिए आज शाम 7 बजे से पहले हल्की सिंचाई ज़रूर कर दें।${cautionHi}`;
    }
    polly_script = `<speak>नमस्ते ${firstName} जी। आज रात तीन बजे के आस पास आपके ${cropHi} के खेत में पाला पड़ने की संभावना है, क्योंकि आसमान साफ है और हवा कम है। <break time="400ms"/>फसल को बचाने के लिए आज शाम सात बजे से पहले हल्की सिंचाई ज़रूर कर दें।${cautionHi}</speak>`;
  } else if (risk === "BLIGHT_WATCH") {
    if (dialect === "bhojpuri") {
      display_text = `प्रणाम ${firstName} जी। पिछला ${fogHrs} घंटा से ${village} में घना कोहरा आ नमी 90% से ऊपर बा। रउआ ${cropHi} के फसल में झुलसा रोग (Late Blight) लाग सकेला। आज यूरिया के छिड़काव मत करीं आ बिहाने पत्ता के जांच जरूर करीं।`;
    } else if (dialect === "maithili") {
      display_text = `प्रणाम ${firstName} जी। पिछला ${fogHrs} घंटा सं ${village} मे घना कुहेस आ नमी 90% सं बेसी अछि। अहाँक ${cropHi} खेत मे झुलसा रोग लागि सकैत अछि। आइ यूरिया नहि छीटब आ भोर मे पात के जांच अवश्य करब।`;
    } else if (dialect === "english") {
      display_text = `Namaste ${firstName} ji. ${fogHrs} consecutive hours of dense fog and >90% humidity detected in ${village} (${district}), raising Late Blight risk on your ${crop} (${stage}). Avoid nitrogen/urea spraying today and inspect leaves tomorrow morning.`;
    } else {
      display_text = `नमस्ते ${firstName} जी। पिछले ${fogHrs} घंटों से ${village} में हवा में नमी 90% से ज़्यादा है और घना कोहरा है। आपकी ${cropHi} (${stage}) की फसल में झुलसा रोग (Late Blight) लग सकता है। आज यूरिया का छिड़काव न करें और सुबह पत्तियों की जांच करें।`;
    }
    polly_script = `<speak>नमस्ते ${firstName} जी। पिछले ${fogHrs} घंटों से हवा में नमी नब्बे प्रतिशत से ज़्यादा है और घना कोहरा है। आपके ${cropHi} की फसल में झुलसा रोग लग सकता है। <break time="400ms"/>आज यूरिया का छिड़काव न करें और सुबह फसल की जांच ज़रूर करें।</speak>`;
  } else {
    if (dialect === "english") {
      display_text = `Namaste ${firstName} ji. Tonight's forecast for your ${crop} plot in ${village} (${district}) is SAFE (Adj Min ${tMin}°C, Dew Pt ${dewPt}°C). No frost or blight intervention needed.`;
    } else if (dialect === "bhojpuri") {
      display_text = `प्रणाम ${firstName} जी। आज रात ${village} में रउआ ${cropHi} के खेत में पाला या झुलसा के कवनो खतरा नइखे। मौसम सामान्य रही।`;
    } else if (dialect === "maithili") {
      display_text = `प्रणाम ${firstName} जी। आइ राति ${village} मे अहाँक ${cropHi} खेत मे पाला वा झुलसाक कोनो खतरा नहि अछि। मौसम सामान्य रहत।`;
    } else {
      display_text = `नमस्ते ${firstName} जी। आज रात ${village} में आपके ${cropHi} के खेत में पाला या झुलसा रोग का कोई खतरा नहीं है। मौसम सामान्य रहेगा।`;
    }
    polly_script = `<speak>नमस्ते ${firstName} जी। आज रात आपके ${cropHi} के खेत में पाला या झुलसा रोग का कोई खतरा नहीं है। <break time="400ms"/>मौसम सामान्य रहेगा।</speak>`;
  }

  const today = new Date().toISOString().slice(0, 10);
  const plotId = plot.plot_id || "plot-demo";
  const s3Url = `https://fasalkavach-voice-advisories.s3.ap-south-1.amazonaws.com/advisories/${plotId}/${today}.mp3`;
  const shortAudioLabel = `fasalkavach.in/a/${plotId}`;
  const shortAudioUrl = `https://${shortAudioLabel}`;

  let smsEn = "";
  let smsHi = "";
  if (risk === "CRITICAL_FROST") {
    smsEn = `FASALKAVACH [CRITICAL FROST]: ${crop} (${district}) risk ~3AM (Dew Pt ${dewPt}C, Wind ${wind}km/h).\nACTION: Light irrigation before 7PM.${
      blightCo ? " Avoid morning urea." : ""
    }\nAudio: ${shortAudioLabel}\nReply 1=Done`;
    smsHi = `फसलकवच [गंभीर पाला चेतावनी]: ${district} (${village}) - ${cropHi} को आज रात ~3 बजे पाले का खतरा है (ओस बिंदु ${dewPt}°C, हवा ${wind} km/h)।\nउपाय: शाम 7 बजे से पहले हल्की सिंचाई करें।${
      blightCo ? " कल सुबह यूरिया न डालें।" : ""
    }\nसुनें: ${shortAudioLabel}\nसिंचाई हो जाने पर 1 लिखकर भेजें।`;
  } else if (risk === "BLIGHT_WATCH") {
    smsEn = `FASALKAVACH [BLIGHT WATCH]: ${crop} (${district}) ${fogHrs}h dense fog >90% RH.\nACTION: Avoid urea spray today; check leaves AM.\nAudio: ${shortAudioLabel}\nReply 1=Checked`;
    smsHi = `फसलकवच [झुलसा रोग सतर्कता]: ${district} (${village}) - ${cropHi} पर ${fogHrs} घंटे घना कोहरा (>90% नमी)।\nउपाय: आज यूरिया का छिड़काव न करें, सुबह पत्तियां जांचें।\nसुनें: ${shortAudioLabel}\nजांच के बाद 1 लिखकर भेजें।`;
  } else {
    smsEn = `FASALKAVACH [SAFE]: ${crop} (${district}) normal tonight (Dew Pt ${dewPt}C). No intervention needed.`;
    smsHi = `फसलकवच [सुरक्षित]: ${district} (${village}) - ${cropHi} के लिए आज रात मौसम सामान्य है।`;
  }

  const primarySms = dialect === "english" ? smsEn : smsHi;

  return {
    plot_id: plotId,
    risk_level: risk,
    advisory: {
      display_text,
      polly_script,
      polly_plain_text: polly_script.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      dialect,
    },
    audio: {
      s3_bucket: "fasalkavach-voice-advisories",
      s3_key: `advisories/${plotId}/${today}.mp3`,
      audio_url: s3Url,
      short_audio_url: shortAudioUrl,
      short_audio_label: shortAudioLabel,
      voice_id: "Kajal",
      language_code: "hi-IN",
      engine: "neural",
      sample_rate: "22050",
      mock_audio: true,
    },
    sms: {
      sms_en: smsEn,
      sms_hi: smsHi,
      primary_sms: primarySms,
      char_count_en: smsEn.length,
      short_audio_url: shortAudioUrl,
      short_audio_label: shortAudioLabel,
      whatsapp_broadcast_url: `https://wa.me/?text=${encodeURIComponent(primarySms)}`,
    },
    sns: {
      status: "mock_dispatched",
      phone_number: plot.phone_number,
      sms_type: "Transactional",
    },
  };
}

const CROP_STAGE_OFFSETS = {
  "Potato:Tuber/Pod": 0.8,
  "Potato:Flowering": 0.6,
  "Potato:Seedling": 0.5,
  "Potato:Vegetative": 0.2,
  "Tomato:Flowering": 1.0,
  "Tomato:Tuber/Pod": 1.0,
  "Tomato:Seedling": 0.8,
  "Tomato:Vegetative": 0.4,
  "Peas:Flowering": 0.7,
  "Peas:Tuber/Pod": 0.7,
  "Peas:Seedling": 0.4,
  "Peas:Vegetative": 0.2,
  "Mustard:Flowering": 0.3,
  "Mustard:Tuber/Pod": 0.3,
  "Mustard:Seedling": 0.2,
  "Mustard:Vegetative": 0.0,
};

function getCropStageOffset(cropType, growthStage) {
  return CROP_STAGE_OFFSETS[`${cropType}:${growthStage}`] ?? 0.0;
}

export function evaluateLocalSimulation(plot, deltaLocal, simOverride, allPlots = [], clusterOffsets = []) {
  const rawTMin = Number(simOverride.temp_c);
  const rh = Number(simOverride.rh_pct);
  const wind = Number(simOverride.wind_kmh);
  const precipitationMm = Number(simOverride.precipitation_mm ?? 0);
  const cloud =
    simOverride.cloud_cover_pct !== undefined
      ? Number(simOverride.cloud_cover_pct)
      : rawTMin <= 5
      ? 12
      : rh >= 90
      ? 78
      : 25;

  const stageOffset = getCropStageOffset(plot.crop_type, plot.growth_stage);
  const frostThresholdC = Number((4.0 + stageOffset).toFixed(2));
  const dewPt = calculateDewPoint(rawTMin, rh);
  const adjTMin = Number((rawTMin + Number(deltaLocal || 0)).toFixed(2));
  const deltaT = Number((adjTMin - dewPt).toFixed(2));

  let fogHours = 0;
  if (simOverride.fog_hours_override !== undefined) {
    fogHours = Number(simOverride.fog_hours_override);
  } else if (rh >= 90 && rawTMin >= 8 && rawTMin <= 18) {
    fogHours = rh >= 92 ? 6 : 4;
  } else if (rh >= 90 && simOverride.force_blight_co_risk) {
    fogHours = 5;
  } else if (rh >= 90) {
    fogHours = 2;
  }

  const isFrost = adjTMin <= frostThresholdC && deltaT <= 2.5 && wind < 5.0 && cloud < 30.0;
  const isBlight = fogHours >= 4 || Boolean(simOverride.force_blight_co_risk);
  const rainGuardrailTriggered = precipitationMm > 2.0;
  const timeToImpactHour = isFrost ? simOverride.time_to_impact_hour || "~2:00 AM" : null;

  let riskLevel = "SAFE";
  let blightCoRisk = false;
  let conflictCaution = null;

  if (isFrost && isBlight) {
    riskLevel = "CRITICAL_FROST";
    blightCoRisk = true;
    conflictCaution = rainGuardrailTriggered
      ? "Frost + Morning Fog Conflict: Prioritizing frost protection while avoiding morning urea/excess spraying."
      : "Frost + Morning Fog Conflict: Prioritizing evening irrigation before 7:00 PM to stop overnight frost; avoid morning urea or excess foliar spraying.";
  } else if (isFrost) {
    riskLevel = "CRITICAL_FROST";
  } else if (isBlight) {
    riskLevel = "BLIGHT_WATCH";
  }

  const cityForecastTemp = plot.city_forecast_temp || Number((rawTMin + 3.4).toFixed(1));

  let safeWindow;
  if (riskLevel === "CRITICAL_FROST") {
    safeWindow = rainGuardrailTriggered
      ? {
          action_window: "Ensure field drainage · Avoid irrigation today",
          spray_status: "AVOID",
          spray_reason: `Rain/soil moisture (${precipitationMm.toFixed(1)} mm > 2 mm) detected — do NOT irrigate; keep drainage clear.`,
        }
      : {
          action_window: "Irrigate 4:30 PM – 6:45 PM today",
          spray_status: "AVOID",
          spray_reason: blightCoRisk
            ? "Prioritize light evening irrigation before 7:00 PM; avoid morning urea/excess spray."
            : "Prioritize light evening irrigation before 7:00 PM to raise soil heat capacity.",
        };
  } else if (rainGuardrailTriggered) {
    safeWindow = {
      action_window: "Ensure drainage · Hold irrigation & sprays",
      spray_status: "AVOID",
      spray_reason: `Significant precipitation (${precipitationMm.toFixed(1)} mm > 2 mm) — avoid irrigation and sprays.`,
    };
  } else if (wind > 10.0) {
    safeWindow = {
      action_window: "Wait for calm dawn window",
      spray_status: "AVOID",
      spray_reason: `Avoid urea/fungicide spray during wind > 10 km/h (wind ${wind} km/h).`,
    };
  } else if (riskLevel === "BLIGHT_WATCH") {
    safeWindow = {
      action_window: "Inspect leaves 7:00 AM – 9:30 AM",
      spray_status: "AVOID",
      spray_reason: "Avoid nitrogen/urea spray during dense fog; check for late blight lesions.",
    };
  } else {
    safeWindow = {
      action_window: "Safe window: 4:30 PM – 6:30 PM",
      spray_status: "SAFE",
      spray_reason: `Calm wind (${wind} km/h) & low drift — safe for scheduled field operations.`,
    };
  }

  const evaluation = {
    plot_id: plot.plot_id,
    cluster_id: plot.cluster_id,
    eval_timestamp: new Date().toISOString(),
    weather_source: "simulator_override",
    risk_level: riskLevel,
    raw_t_min: rawTMin,
    delta_local: Number(deltaLocal || 0),
    adjusted_t_min: adjTMin,
    crop_stage_offset: stageOffset,
    frost_threshold_c: frostThresholdC,
    time_to_impact_hour: timeToImpactHour,
    dew_point: dewPt,
    dew_point_depression: deltaT,
    relative_humidity_pct: rh,
    wind_speed_kmh: wind,
    cloud_cover_pct: cloud,
    precipitation_mm: precipitationMm,
    rain_guardrail_triggered: rainGuardrailTriggered,
    consecutive_fog_hours: fogHours,
    blight_co_risk: blightCoRisk,
    conflict_caution: conflictCaution,
    city_forecast_temp: cityForecastTemp,
    city_gap_reason:
      riskLevel === "CRITICAL_FROST"
        ? `District report shows ${cityForecastTemp}°C (Safe), missing ground-level dew-point depression ΔT=${deltaT}°C & calm wind ${wind} km/h${
            timeToImpactHour ? ` (Impact ${timeToImpactHour})` : ""
          }.`
        : riskLevel === "BLIGHT_WATCH"
        ? `District report misses ${fogHours}h stagnant canopy fog (RH ${rh}%) inside ${plot.crop_type} rows.`
        : `Ground telemetry aligns with district forecast (${cityForecastTemp}°C); low frost/blight risk.`,
    safe_window: safeWindow,
  };

  const advisory_dispatch = buildLocalDualAdvisory(plot, evaluation);

  // Shared Household / Village Phone consolidated digest
  let household_digest = null;
  const siblings = allPlots.filter((p) => p.phone_number === plot.phone_number);
  if (siblings.length > 1) {
    const linesHi = ["फसलकवच [4 PM साझा अलर्ट]:"];
    siblings.forEach((sib) => {
      const sibDelta =
        clusterOffsets.find((c) => c.cluster_id === sib.cluster_id)?.delta_local ?? 0;
      const sibRisk =
        sib.plot_id === plot.plot_id
          ? riskLevel
          : adjTMin + (sibDelta - Number(deltaLocal || 0)) <= 4.0 && deltaT <= 2.5 && wind < 5
          ? "CRITICAL_FROST"
          : sib.evaluation?.risk_level || riskLevel;
      const cropHi = CROP_HI[sib.crop_type] || sib.crop_type;
      const riskHi =
        sibRisk === "CRITICAL_FROST"
          ? "गंभीर पाला चेतावनी"
          : sibRisk === "BLIGHT_WATCH"
          ? "झुलसा रोग सतर्कता"
          : "मौसम सामान्य";
      const actHi =
        sibRisk === "CRITICAL_FROST"
          ? "7PM से पहले सिंचाई"
          : sibRisk === "BLIGHT_WATCH"
          ? "यूरिया न डालें"
          : "सामान्य";
      linesHi.push(`- ${sib.farmer_name} (${cropHi}, ${sib.village}): ${riskHi} -> ${actHi}`);
    });
    linesHi.push("सिंचाई हो जाने पर 1 लिखकर भेजें।");
    const consolidatedSmsHi = linesHi.join("\n");
    household_digest = {
      phone_number: plot.phone_number,
      plot_count: siblings.length,
      plot_ids: siblings.map((s) => s.plot_id),
      consolidated_sms_hi: consolidatedSmsHi,
      whatsapp_broadcast_url: `https://wa.me/?text=${encodeURIComponent(consolidatedSmsHi)}`,
    };
  }

  return { evaluation, advisory_dispatch, household_digest };
}

export async function runRiskEvaluation({
  plot,
  deltaLocal,
  simulatorOverride,
  allPlots,
  clusterOffsets,
  silentSafe = true,
  previousRiskLevel,
}) {
  const remote = await tryFetchBackend(
    "/api/evaluate",
    {
      method: "POST",
      body: JSON.stringify({
        plot,
        plot_id: plot.plot_id,
        delta_local: deltaLocal,
        simulator_override: simulatorOverride,
        silent_safe: silentSafe,
        previous_risk_level: previousRiskLevel ?? plot?.evaluation?.risk_level,
      }),
    },
    22000
  );
  if (remote?.evaluation) return remote;
  const local = evaluateLocalSimulation(plot, deltaLocal, simulatorOverride, allPlots, clusterOffsets);
  const prevRisk = previousRiskLevel ?? plot?.evaluation?.risk_level;
  const isAllClear =
    local.evaluation.risk_level === "SAFE" &&
    (prevRisk === "CRITICAL_FROST" || prevRisk === "BLIGHT_WATCH");
  const shouldSendSafe = !silentSafe || isAllClear;
  return {
    ...local,
    advisory_dispatch: {
      ...local.advisory_dispatch,
      silent: local.evaluation.risk_level === "SAFE" ? !shouldSendSafe : false,
      notice_type:
        local.evaluation.risk_level === "SAFE"
          ? isAllClear
            ? "ALL_CLEAR"
            : "QUIET_SAFE"
          : "ALERT",
    },
  };
}

export async function registerNewPlot(formData, allPlots, clusterOffsets) {
  const remote = await tryFetchBackend("/api/plots", {
    method: "POST",
    body: JSON.stringify(formData),
  });
  if (remote?.plot) return remote;

  const areaVal = Number(formData.area_value || 1);
  const areaUnit = (formData.area_unit || "bigha").toLowerCase();
  const areaAcres = Number((areaUnit === "bigha" ? areaVal * 0.625 : areaVal).toFixed(2));
  const district = formData.district || "Nalanda";
  const village = formData.village || "Hilsa";
  const clusterId = `${district.toLowerCase().replace(/\s+/g, "-")}-${village
    .toLowerCase()
    .replace(/\s+/g, "-")}`;

  const newPlot = {
    plot_id: `plot-${Math.random().toString(36).slice(2, 8)}`,
    farmer_name: formData.farmer_name,
    land_name: (formData.land_name || "").trim(),
    phone: formData.phone_number,
    phone_number: formData.phone_number,
    village,
    district,
    state: formData.state || "Bihar",
    pin_code: formData.pin_code || "801302",
    cluster_id: clusterId,
    latitude: Number(formData.latitude),
    longitude: Number(formData.longitude),
    crop_type: formData.crop_type,
    growth_stage: formData.growth_stage,
    area_value: areaVal,
    area_unit: areaUnit,
    area_acres: areaAcres,
    dialect: (formData.dialect || "hindi").toLowerCase(),
    city_forecast_temp: 8.2,
  };

  // Run baseline check (try live Open-Meteo directly if online, else baseline local check)
  let simBaseline = { temp_c: 5.8, rh_pct: 84, wind_kmh: 4.5, cloud_cover_pct: 25 };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const omRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${newPlot.latitude}&longitude=${newPlot.longitude}&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,cloud_cover&timezone=Asia%2FKolkata&forecast_days=2`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (omRes.ok) {
      const om = await omRes.json();
      const temps = om?.hourly?.temperature_2m || [];
      const rhs = om?.hourly?.relative_humidity_2m || [];
      const winds = om?.hourly?.wind_speed_10m || [];
      const clouds = om?.hourly?.cloud_cover || [];
      if (temps.length > 0) {
        const idx = temps.reduce((best, t, i) => (t < temps[best] ? i : best), 0);
        simBaseline = {
          temp_c: temps[idx],
          rh_pct: rhs[idx] ?? 85,
          wind_kmh: winds[idx] ?? 4,
          cloud_cover_pct: clouds[idx] ?? 25,
        };
      }
    }
  } catch {
    // Use baseline fallback
  }

  const existingDelta = clusterOffsets.find((c) => c.cluster_id === clusterId)?.delta_local ?? 0;
  const { evaluation, advisory_dispatch } = evaluateLocalSimulation(
    newPlot,
    existingDelta,
    simBaseline,
    [...allPlots, newPlot],
    clusterOffsets
  );

  return {
    plot: { ...newPlot, evaluation },
    evaluation,
    advisory_dispatch,
  };
}

export async function updatePlot(plotId, updates, allPlots = [], clusterOffsets = []) {
  const remote = await tryFetchBackend(
    `/api/plots/${encodeURIComponent(plotId)}`,
    {
      method: "PUT",
      body: JSON.stringify(updates),
    },
    18000
  );
  if (remote?.plot) return { ...remote, source: "backend" };

  const existing = allPlots.find((p) => p.plot_id === plotId);
  if (!existing) return null;

  const areaVal = Number(updates.area_value ?? existing.area_value ?? 1);
  const areaUnit = String(updates.area_unit ?? existing.area_unit ?? "bigha").toLowerCase();
  const areaAcres = Number((areaUnit === "bigha" ? areaVal * 0.625 : areaVal).toFixed(2));
  const district = updates.district || existing.district || "Nalanda";
  const village = updates.village || existing.village || "Hilsa";
  const clusterId = `${district.toLowerCase().replace(/\s+/g, "-")}-${village
    .toLowerCase()
    .replace(/\s+/g, "-")}`;

  const merged = {
    ...existing,
    ...updates,
    area_value: areaVal,
    area_unit: areaUnit,
    area_acres: areaAcres,
    district,
    village,
    cluster_id: clusterId,
    dialect: String(updates.dialect ?? existing.dialect ?? "hindi").toLowerCase(),
    updated_at: new Date().toISOString(),
  };

  const clusterDelta =
    clusterOffsets.find((c) => c.cluster_id === clusterId)?.delta_local ?? 0;
  const { evaluation } = evaluateLocalSimulation(
    merged,
    clusterDelta,
    null,
    allPlots.map((p) => (p.plot_id === plotId ? merged : p)),
    clusterOffsets
  );

  return {
    plot: { ...merged, evaluation },
    evaluation,
    source: "local",
  };
}

export async function deletePlot(plotId) {
  const remote = await tryFetchBackend(
    `/api/plots/${encodeURIComponent(plotId)}`,
    { method: "DELETE" },
    15000
  );
  if (remote?.deleted) return { ...remote, source: "backend" };
  return { deleted: true, plot_id: plotId, source: "local" };
}

export async function submitGroundTruthFeedback({
  plot,
  outcome,
  irrigationDone,
  previousAlert,
  clusterOffset,
}) {
  const remote = await tryFetchBackend("/api/feedback", {
    method: "POST",
    body: JSON.stringify({
      plot_id: plot.plot_id,
      outcome,
      irrigation_done: irrigationDone,
      previous_alert: previousAlert,
    }),
  });
  if (remote?.feedback) return remote;

  const clamp = (v) => Number(Math.max(-1.0, Math.min(1.0, v)).toFixed(2));
  const deltaBefore = clamp(Number(clusterOffset?.delta_local ?? 0));
  let safeWindow = Number(clusterOffset?.morning_safe_reports ?? clusterOffset?.consecutive_false_positives ?? 0);
  let frostConfirmed = Number(clusterOffset?.frost_confirmed_count ?? 0);
  let deltaAfter = deltaBefore;
  let fatigueAdjusted = false;

  if (outcome === "FROST_SEEN") {
    safeWindow = 0;
    frostConfirmed += 1;
    deltaAfter = deltaBefore < 0 ? 0.0 : clamp(deltaBefore + 0.25);
  } else {
    if (previousAlert === "CRITICAL_FROST" && !irrigationDone) {
      safeWindow += 1;
      if (safeWindow >= 2) {
        deltaAfter = clamp(deltaBefore - 0.25);
        fatigueAdjusted = true;
        safeWindow = 0;
      }
    }
  }

  let savingsAdded = 0;
  if (previousAlert === "CRITICAL_FROST" && irrigationDone) {
    const rate = CROP_VALUE_PER_ACRE_INR[plot.crop_type] || 50000;
    const acres =
      Number(plot.area_acres) ||
      (plot.area_unit === "bigha" ? Number(plot.area_value || 1) * 0.625 : Number(plot.area_value || 1));
    savingsAdded = Math.round(acres * rate);
  }

  const updatedCluster = {
    cluster_id: plot.cluster_id,
    district: plot.district,
    block: plot.village,
    delta_local: deltaAfter,
    consecutive_false_positives: safeWindow,
    morning_safe_reports: safeWindow,
    total_reports: Number(clusterOffset?.total_reports ?? 0) + 1,
    frost_confirmed_count: frostConfirmed,
    estimated_savings_inr: Number(clusterOffset?.estimated_savings_inr ?? 0) + savingsAdded,
    updated_at: new Date().toISOString(),
  };

  const feedback = {
    feedback_id: `fb-${Math.random().toString(36).slice(2, 8)}`,
    plot_id: plot.plot_id,
    farmer_name: plot.farmer_name,
    village: `${plot.village}, ${plot.district}`,
    cluster_id: plot.cluster_id,
    outcome,
    irrigation_done: irrigationDone,
    previous_alert: previousAlert,
    delta_local_before: deltaBefore,
    delta_local_after: deltaAfter,
    fatigue_adjusted: fatigueAdjusted,
    savings_added_inr: savingsAdded,
    reported_at: new Date().toISOString(),
  };

  return { feedback, cluster_offset: updatedCluster };
}

export async function analyzeLeafPhoto({ imageBase64, mediaType, filename, cropType, demoHint, dialect = "hindi" }) {
  const remote = await tryFetchBackend(
    "/api/leaf-triage",
    {
      method: "POST",
      body: JSON.stringify({
        image_base64: imageBase64,
        media_type: mediaType,
        filename,
        crop_type: cropType,
        demo_hint: demoHint,
        dialect,
      }),
    },
    25000
  );
  if (remote?.diagnosis) return remote;

  if (imageBase64 && !demoHint && API_BASE_URL) {
    return {
      crop_type: cropType,
      model_used: "offline_fallback",
      is_fallback: true,
      diagnosis: "UNRECOGNIZED",
      diagnosis_label_hi: "लाइव जांच से संपर्क नहीं हो सका",
      diagnosis_label_en: "Could Not Reach Live Vision Server",
      confidence_pct: 0,
      severity: "LOW",
      observed_symptoms: ["Network timeout or unauthenticated session prevented Gemini Vision analysis."],
      verdict_lines_hi: [
        "इस फोटो की लाइव AI जांच पूरी नहीं हो सकी, इसलिए कोई अनुमानित परिणाम नहीं दिखाया गया।",
        "कृपया इंटरनेट जांचें या लॉगिन करके साफ रोशनी में ली गई पत्ती की फोटो दोबारा भेजें।",
        "आपात स्थिति में नजदीकी कृषि सलाहकार या सरपंच से संपर्क करें।",
      ],
      audio: { audio_url: "", mock_audio: true },
    };
  }

  const combined = `${filename || ""} ${demoHint || ""}`.toLowerCase();
  let category = "LATE_BLIGHT";
  if (combined.includes("frost") || combined.includes("pala") || combined.includes("burn")) {
    category = "FROST_BURN";
  } else if (combined.includes("healthy") || combined.includes("green") || combined.includes("ok")) {
    category = "HEALTHY";
  }

  const verdicts = {
    LATE_BLIGHT: {
      diagnosis: "LATE_BLIGHT",
      diagnosis_label_hi: "झुलसा रोग (Late Blight)",
      diagnosis_label_en: "Early Late Blight Lesions",
      confidence_pct: 91,
      severity: "HIGH",
      verdict_lines_hi: [
        "पत्तियों के किनारों पर गहरे भूरे-काले पानी जैसे धब्बे झुलसा रोग (Phytophthora infestans) के शुरुआती लक्षण हैं।",
        "कल सुबह कोहरा छंटने के बाद मैनकोज़ेब (Mancozeb 75% WP, 2 ग्राम/लीटर) का छिड़काव करें।",
        "अभी खेत में यूरिया बिल्कुल न डालें और संक्रमित पत्तियों को खेत से बाहर निकाल दें।",
      ],
      polly_script:
        '<speak>फसलकवच पत्ता जांच परिणाम। आपकी फसल की पत्तियों पर झुलसा रोग के शुरुआती लक्षण दिख रहे हैं। <break time="400ms"/>कल सुबह कोहरा छंटने के बाद फफूंदनाशी का छिड़काव करें और यूरिया बिल्कुल न डालें।</speak>',
    },
    FROST_BURN: {
      diagnosis: "FROST_BURN",
      diagnosis_label_hi: "पाला चोट (Frost Burn)",
      diagnosis_label_en: "Radiative Frost Cell Damage",
      confidence_pct: 89,
      severity: "HIGH",
      verdict_lines_hi: [
        "ऊपरी पत्तियों का झुलसा हुआ, मुड़ा और मुरझाया रंग रात के पाले (Frost Injury) से कोशिका जमने का संकेत है।",
        "आज शाम 7 बजे से पहले हल्की सिंचाई करें ताकि मिट्टी का तापमान बना रहे और आगे नुकसान न हो।",
        "प्रभावित पत्तियों को तुरंत न काटें; हल्की धूप निकलने पर घुलनशील पोटाश (NPK 0:0:50) का छिड़काव मददगार होगा।",
      ],
      polly_script:
        '<speak>फसलकवच पत्ता जांच परिणाम। पत्तियों पर पाले की चोट के लक्षण दिखाई दे रहे हैं। <break time="400ms"/>आगे बचाव के लिए आज शाम सात बजे से पहले खेत में हल्की सिंचाई ज़रूर कर दें।</speak>',
    },
    HEALTHY: {
      diagnosis: "HEALTHY",
      diagnosis_label_hi: "स्वस्थ पत्ता (Healthy Leaf)",
      diagnosis_label_en: "Healthy Foliage — No Active Lesion",
      confidence_pct: 95,
      severity: "LOW",
      verdict_lines_hi: [
        "पत्ती का रंग गहरा हरा और सतह साफ है — अभी झुलसा रोग या पाले की कोई चोट नहीं दिख रही है।",
        "नियमित निगरानी जारी रखें और अनावश्यक फफूंदनाशी छिड़काव से बचें।",
        "शाम 4 बजे के फसलकवच मौसम अलर्ट के अनुसार ही सिंचाई या खाद का निर्णय लें।",
      ],
      polly_script:
        '<speak>फसलकवच पत्ता जांच परिणाम। आपकी फसल की पत्तियां बिल्कुल स्वस्थ हैं और कोई रोग नहीं है। <break time="400ms"/>शाम चार बजे के मौसम अलर्ट का पालन करते रहें।</speak>',
    },
  };

  return {
    crop_type: cropType,
    model_used: "mock-bedrock-vision (apac.amazon.nova-lite-v1:0)",
    ...verdicts[category],
  };
}

export function buildGreetingMessage(plot = {}, evaluation = {}, language = "hindi") {
  const lang = String(language || plot.dialect || "hindi").toLowerCase();
  const firstName = (plot.farmer_name || "किसान").split(" ")[0];
  const crop = plot.crop_type || "Potato";
  const cropHi = CROP_HI[crop] || crop;
  const stage = plot.growth_stage || "Vegetative";
  const village = plot.village || "आपके गाँव";
  const risk = evaluation.risk_level || "SAFE";
  const impact = evaluation.time_to_impact_hour || "~3:00 AM";
  const tMin = evaluation.adjusted_t_min ?? 3.5;

  let text = "";
  if (lang === "english") {
    const riskSummary =
      risk === "CRITICAL_FROST"
        ? `Critical Frost alert tonight (${tMin}°C min, likely impact around ${impact}).`
        : risk === "BLIGHT_WATCH"
        ? `Blight Watch is active tonight due to dense fog and high humidity.`
        : `tonight's microclimate looks Safe (${tMin}°C min).`;
    text = `Namaste ${firstName} ji! I'm your FasalKavach advisor for your ${crop} (${stage}) plot in ${village} — ${riskSummary} Tap a question or press the mic to ask by voice.`;
  } else if (lang === "bhojpuri") {
    const riskBho =
      risk === "CRITICAL_FROST"
        ? `आज रात पाला के गंभीर खतरा बा (न्यूनतम ${tMin}°C, असर लगभग ${impact})।`
        : risk === "BLIGHT_WATCH"
        ? `आज घना कोहरा आ बेसी नमी से झुलसा रोग (Blight Watch) के निगरानी बा।`
        : `आज रात मौसम सुरक्षित बा (न्यूनतम ${tMin}°C)।`;
    text = `प्रणाम ${firstName} जी! ${village} में रउआ ${cropHi} (${stage}) खेत खातिर ${riskBho} नीचे के सवाल छुईं भा माइक दबा के भोजपुरी/हिंदी में बोलीं।`;
  } else if (lang === "maithili") {
    const riskMai =
      risk === "CRITICAL_FROST"
        ? `आइ राति पालाक गंभीर खतरा अछि (न्यूनतम ${tMin}°C, असर लगभग ${impact})।`
        : risk === "BLIGHT_WATCH"
        ? `आइ घना कुहेस आ बेसी नमी सं झुलसा रोगक निगरानी सक्रिय अछि।`
        : `आइ राति मौसम सुरक्षित अछि (न्यूनतम ${tMin}°C)।`;
    text = `प्रणाम ${firstName} जी! ${village} मे अहाँक ${cropHi} (${stage}) खेत लेल ${riskMai} नीचाँक प्रश्न चुनू वा माइक दबा कऽ अपन भाषा मे पूछू।`;
  } else {
    const riskHi =
      risk === "CRITICAL_FROST"
        ? `आज रात गंभीर पाले की चेतावनी है (न्यूनतम ${tMin}°C, संभावित असर लगभग ${impact})।`
        : risk === "BLIGHT_WATCH"
        ? `आज घने कोहरे और अधिक नमी के कारण झुलसा रोग (Blight Watch) की निगरानी सक्रिय है।`
        : `आज रात मौसम सुरक्षित है (न्यूनतम ${tMin}°C)।`;
    text = `नमस्ते ${firstName} जी! ${village} में आपकी ${cropHi} (${stage}) की फसल के लिए ${riskHi} नीचे दिए सवाल चुनें या माइक दबाकर पूछें।`;
  }

  const starterChips =
    risk === "CRITICAL_FROST"
      ? [
          {
            id: "starter-irr",
            label: lang === "english" ? "How to irrigate tonight?" : lang === "bhojpuri" ? "साँझ के पानी कइसे दीं?" : lang === "maithili" ? "सांझ मे पटवन कोना करू?" : "शाम को सिंचाई कैसे करें?",
            query: lang === "english" ? "How and when should I irrigate tonight?" : lang === "bhojpuri" ? "आज साँझ के सिंचाई कब आ कितना करीं?" : lang === "maithili" ? "आइ सांझ मे पटवन कहिया आ कतेक करू?" : "आज शाम सिंचाई कब और कितनी करें?",
          },
          {
            id: "starter-urea",
            label: lang === "english" ? "Spray urea today?" : lang === "bhojpuri" ? "आज यूरिया छींटीं?" : lang === "maithili" ? "आइ यूरिया छीटब?" : "क्या आज यूरिया छिड़कें?",
            query: lang === "english" ? "Should I spray urea today?" : lang === "bhojpuri" ? "का आज यूरिया छींटल ठीक रही?" : lang === "maithili" ? "की आइ यूरिया छीटब ठीक रहत?" : "क्या आज यूरिया छिड़कें?",
          },
          {
            id: "starter-morning",
            label: lang === "english" ? "Tomorrow morning check?" : lang === "bhojpuri" ? "बिहाने खेत में का देखीं?" : lang === "maithili" ? "भोर मे की जांच करू?" : "कल सुबह खेत में क्या देखें?",
            query: lang === "english" ? "What should I check tomorrow morning?" : lang === "bhojpuri" ? "काल्ह बिहाने खेत में का देखे के बा?" : lang === "maithili" ? "काल्हि भोर खेत मे की देखब?" : "कल सुबह खेत में क्या देखें?",
          },
        ]
      : risk === "BLIGHT_WATCH"
      ? [
          {
            id: "starter-fog",
            label: lang === "english" ? "Is tonight's fog risky?" : lang === "bhojpuri" ? "कोहरा से खतरा बा?" : lang === "maithili" ? "कुहेस सं खतरा अछि?" : "क्या आज के कोहरे से खतरा है?",
            query: lang === "english" ? "Is tonight's fog dangerous for my crop?" : lang === "bhojpuri" ? "का आज के कोहरा फसल खातिर खतरनाक बा?" : lang === "maithili" ? "की आइ के कुहेस फसल लेल खतरनाक अछि?" : "क्या आज का कोहरा फसल के लिए खतरनाक है?",
          },
          {
            id: "starter-urea",
            label: lang === "english" ? "Urea or fungicide?" : lang === "bhojpuri" ? "यूरिया भा दवाई छींटीं?" : lang === "maithili" ? "यूरिया वा दवा छीटब?" : "यूरिया या दवा छिड़कें?",
            query: lang === "english" ? "Can I apply urea or fungicide today?" : lang === "bhojpuri" ? "का यूरिया भा झुलसा के दवाई छींटीं?" : lang === "maithili" ? "की यूरिया वा झुलसाक दवा छीटब?" : "क्या यूरिया या दवा छिड़कें?",
          },
          {
            id: "starter-morning",
            label: lang === "english" ? "Spot blight at dawn?" : lang === "bhojpuri" ? "बिहाने झुलसा कइसे चीन्हीं?" : lang === "maithili" ? "भोर मे झुलसा कोना चीन्ही?" : "सुबह झुलसा कैसे पहचानें?",
            query: lang === "english" ? "How do I check for blight tomorrow morning?" : lang === "bhojpuri" ? "बिहाने झुलसा रोग के जांच कइसे करीं?" : lang === "maithili" ? "भोर मे झुलसा रोगक जांच कोना करू?" : "सुबह झुलसा रोग की पहचान कैसे करें?",
          },
        ]
      : [
          {
            id: "starter-urea",
            label: lang === "english" ? "Best fertilizer time?" : lang === "bhojpuri" ? "खाद छींटे के सही समय?" : lang === "maithili" ? "खाद छीटबाक सही समय?" : "खाद का सही समय?",
            query: lang === "english" ? "When is the best time to spray fertilizer?" : "खाद या छिड़काव का सही समय क्या है?",
          },
          {
            id: "starter-irr",
            label: lang === "english" ? "Irrigate tonight?" : lang === "bhojpuri" ? "आज पानी दीं?" : lang === "maithili" ? "आइ पटवन करू?" : "क्या आज रात सिंचाई करें?",
            query: lang === "english" ? "Do I need to irrigate tonight?" : "क्या आज रात सिंचाई की जरूरत है?",
          },
          {
            id: "starter-morning",
            label: lang === "english" ? "Morning crop check?" : lang === "bhojpuri" ? "बिहाने के जांच?" : lang === "maithili" ? "भोरुक जांच?" : "सुबह खेत जांच?",
            query: lang === "english" ? "What morning checks should I do?" : "सुबह खेत की सामान्य जांच कैसे करें?",
          },
        ];

  return {
    id: `bot-greeting-${plot.plot_id || "default"}`,
    role: "bot",
    topic: "greeting",
    text,
    followUps: starterChips,
    createdAt: new Date().toISOString(),
  };
}

function inferConversationTopic(userText = "", messages = []) {
  const q = String(userText || "").toLowerCase();

  // Direct intent matches (Hindi Devanagari + Bhojpuri/Maithili + Romanized Hinglish + English)
  if (/fungicide|mancozeb|dawa|davai|medicine|फफूंद|दवा|दवाई/.test(q)) {
    return "spray_fungicide";
  }
  if (/urea|fertilizer|nitrogen|potash|khad|yuriya|chhidk|chhit|यूरिया|खाद|पोटाश|छीट|छिड़क/.test(q)) {
    return "urea";
  }
  if (/irrigat|water|moisture|drain|sinch|pani|paani|patwan|सिंच|पानी|पटवन|नमी|मेड़/.test(q)) {
    return "irrigation";
  }
  if (/fog|humidity|blight|fung|spot|yellow|kohra|kuhes|jhulsa|कोहरा|कुहेस|झुलसा|धब्ब|पीला|सड़/.test(q)) {
    return "fog_blight";
  }
  if (/frost|cold|freeze|temp|nursery|mulch|pala|paala|thand|पाला|ठंड|पौध|लउक|पुआल/.test(q)) {
    return "frost";
  }
  if (/morning|tomorrow|dawn|check|report|subah|bihan|bihane|bhor|kal|kaalh|सुबह|कल|काल्ह|बिहाने|भोर|जांच/.test(q)) {
    return "morning_check";
  }

  // Context-aware follow-up detection ("How much?", "Why?", "When?", "What next?")
  const lastBot = [...messages].reverse().find((m) => m.role === "bot" && m.topic);
  const lastTopic = lastBot?.topic || "general";

  if (/how much|quantity|dose|kitna|ketna|katek|kab|kahiya|when|time|how|kaise|kona|why|kyon|kyo|kaahe|kahe|after|then|कितन|केतन|कतेक|कब|कहिया|कैसे|कोना|क्यों|काहे|बाद/.test(q)) {
    return lastTopic;
  }

  return lastTopic !== "greeting" ? lastTopic : "general";
}

function buildLocalMultiTurnReply({ plot = {}, evaluation = {}, messages = [], language = "hindi" }) {
  const lang = String(language || plot.dialect || "hindi").toLowerCase();
  const isEn = lang === "english";
  const isBho = lang === "bhojpuri";
  const isMai = lang === "maithili";

  const pickLang = (en, hi, bho, mai) => {
    if (isEn) return en;
    if (isBho) return bho;
    if (isMai) return mai;
    return hi;
  };

  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const query = lastUser?.text || "";
  const qLower = query.toLowerCase();
  const topic = inferConversationTopic(query, messages);

  const crop = plot.crop_type || "Potato";
  const cropHi = CROP_HI[crop] || crop;
  const stage = plot.growth_stage || "Vegetative";
  const risk = evaluation.risk_level || "SAFE";
  const tMin = evaluation.adjusted_t_min ?? 3.5;
  const rh = evaluation.relative_humidity_pct ?? 85;
  const wind = evaluation.wind_speed_kmh ?? 3.0;
  const precip = Number(evaluation.precipitation_mm ?? 0);
  const fogHrs = evaluation.continuous_fog_hours ?? 4;
  const impact = evaluation.time_to_impact_hour || "~3:00 AM";
  const windowStr = evaluation.safe_window?.action_window || "4:30 PM – 6:45 PM";

  const isWhy = /why|kyon|kyo|kaahe|kahe|reason|क्यों|काहे|कारण/.test(qLower);
  const isHowMuch = /how much|quantity|dose|kitna|ketna|katek|कितन|केतन|कतेक|मात्रा/.test(qLower);

  let reply = "";
  let followUps = [];

  if (topic === "urea") {
    if (isWhy) {
      reply = pickLang(
        `Urea pushes soft, watery new leaves on ${crop} (${stage}), which freeze faster around ${impact} (${tMin}°C) and invite Late Blight spores at ${rh}% humidity. Wait until daytime sun clears fog.`,
        `यूरिया से ${cropHi} (${stage}) की पत्तियां नरम और पानी भरी हो जाती हैं, जिससे ${tMin}°C पर पाला जल्दी मारता है और ${rh}% नमी में झुलसा तेजी से फैलता है। धूप निकलने तक रुकें।`,
        `यूरिया डलला से ${cropHi} (${stage}) के पत्ता नरम हो जाला, जवना पर ${tMin}°C ठंड में पाला जल्दी लागेला आ ${rh}% नमी में झुलसा बढ़ जाला। मौसम साफ होखला पर ही खाद दीं।`,
        `यूरिया सं ${cropHi} (${stage}) के पात नरम आ रसदार भऽ जाइत अछि, जे ${tMin}°C पर पाला आ ${rh}% नमी मे झुलसा जल्दी पकड़ैत अछि। रौद निकलला पर ही प्रयोग करू।`
      );
    } else if (risk === "CRITICAL_FROST" || risk === "BLIGHT_WATCH") {
      reply = pickLang(
        `Skip urea today on ${crop} (${stage}) — ${risk === "CRITICAL_FROST" ? `frost risk (${tMin}°C)` : `high humidity (${rh}%)`} makes nitrogen harmful right now. Protect leaves until morning.`,
        `आज ${cropHi} (${stage}) में यूरिया बिल्कुल न डालें — ${risk === "CRITICAL_FROST" ? `पाले (${tMin}°C)` : `अधिक नमी (${rh}%)`} में यूरिया से फसल कमजोर होगी।`,
        `आज ${cropHi} (${stage}) में यूरिया मत छींटीं — ${risk === "CRITICAL_FROST" ? `पाला (${tMin}°C)` : `बेसी नमी (${rh}%)`} के समय यूरिया से पत्ता खराब हो सकेला।`,
        `आइ ${cropHi} (${stage}) खेत मे यूरिया नहि छीटब — ${risk === "CRITICAL_FROST" ? `पाला (${tMin}°C)` : `बेसी नमी (${rh}%)`} मे यूरिया सं पात कमजोर पड़त।`
      );
    } else {
      reply = pickLang(
        `Tonight is SAFE (${tMin}°C), but skip evening spraying now (wind ${wind} km/h). Apply balanced fertilizer tomorrow morning 7 AM – 10 AM.`,
        `आज रात मौसम सुरक्षित है (${tMin}°C), पर अभी शाम को छिड़काव न करें। कल सुबह 7 से 10 बजे शांत हवा (${wind} km/h) में खाद दे सकते हैं।`,
        `आज रात मौसम सुरक्षित बा (${tMin}°C), बाकि साँझ के मत छींटीं। काल्ह बिहाने 7 से 10 बजे शांत हवा में खाद दीं।`,
        `आइ राति मौसम सुरक्षित अछि (${tMin}°C), मुदा सांझ मे नहि छीटब। काल्हि भोर 7 सं 10 बजे शांत हवा मे खाद दऽ सकैत छी।`
      );
    }
    followUps = [
      {
        id: "fu-urea-why",
        label: pickLang("Why skip urea?", "यूरिया क्यों नहीं?", "यूरिया काहे ना छींटीं?", "यूरिया किएक नहि?"),
        query: pickLang("Why should I skip urea today?", "आज यूरिया क्यों नहीं डालें?", "आज यूरिया काहे मत छींटीं?", "आइ यूरिया किएक नहि छीटब?"),
      },
      {
        id: "fu-irr",
        label: pickLang("Irrigate tonight?", "आज सिंचाई करें?", "आज पानी दीं?", "आइ पटवन करू?"),
        query: pickLang("Should I irrigate tonight?", "क्या आज सिंचाई करें?", "का आज सिंचाई करीं?", "की आइ पटवन करू?"),
      },
    ];
  } else if (topic === "spray_fungicide") {
    if (isHowMuch) {
      reply = pickLang(
        `Mix 2 grams Mancozeb 75% WP per liter of clean water (about 300–400g in 150–200L per acre) and spray evenly on lower and upper ${crop} leaves once fog lifts.`,
        `प्रति लीटर साफ पानी में 2 ग्राम मैनकोज़ेब 75% WP मिलाएं (लगभग 150–200 लीटर पानी प्रति एकड़) और कोहरा हटने के बाद पत्तियों पर हल्का छिड़काव करें।`,
        `1 लीटर साफ पानी में 2 ग्राम मैनकोज़ेब 75% WP मिलाईं (एक एकड़ खातिर करीब 150-200 लीटर घोल) आ कोहरा हटला के बादे पत्ता पर छिड़कीं।`,
        `1 लीटर साफ पानि मे 2 ग्राम मैनकोज़ेब 75% WP मिलाउ (प्रति एकड़ लगभग 150-200 लीटर घोल) आ कुहेस हटलाक बाद पात पर छिड़काव करू।`
      );
    } else {
      reply = pickLang(
        `If dark blight patches appear on ${crop}, spray Mancozeb 75% WP (2g/L) tomorrow morning 9 AM – 11 AM after fog clears and leaves dry.`,
        `यदि ${cropHi} की पत्तियों पर काले धब्बे दिखें, तो कल सुबह 9–11 बजे कोहरा हटने के बाद मैनकोज़ेब 75% WP (2 ग्राम/लीटर) का छिड़काव करें।`,
        `अगर ${cropHi} के पत्ता पर काला दाग लउके, त काल्ह बिहाने 9 से 11 बजे कोहरा साफ भइला पर मैनकोज़ेब (2 ग्राम/लीटर) के छिड़काव करीं।`,
        `यदि ${cropHi} पात पर करिया दाग देखाय, तँ काल्हि भोर 9 सं 11 बजे कुहेस साफ भेला पर मैनकोज़ेब (2 ग्राम/लीटर) छीटब।`
      );
    }
    followUps = [
      {
        id: "fu-dose",
        label: pickLang("How much dose?", "कितनी मात्रा मिलाएं?", "कितना दवाई मिलाईं?", "कतेक मात्रा मिलाउ?"),
        query: pickLang("How much spray dose per liter?", "कितना पानी और दवा मिलाएं?", "कितना दवाई आ पानी मिलाईं?", "कतेक पानि आ दवा मिलाउ?"),
      },
      {
        id: "fu-morning",
        label: pickLang("Morning leaf check?", "सुबह पत्ती कैसे जांचें?", "बिहाने पत्ता कइसे देखीं?", "भोर मे पात कोना देखब?"),
        query: pickLang("How to inspect leaves tomorrow morning?", "कल सुबह पत्ती की जांच कैसे करें?", "काल्ह बिहाने पत्ता कइसे जांचीं?", "काल्हि भोर पात कोना जांचब?"),
      },
    ];
  } else if (topic === "irrigation") {
    if (precip > 2) {
      reply = pickLang(
        `Do NOT irrigate tonight — ${precip} mm rain already wet the soil. Keep field drainage clear around ${crop} beds.`,
        `आज सिंचाई बिल्कुल न करें — ${precip} मिमी बारिश से नमी पर्याप्त है। ${cropHi} की क्यारियों से पानी निकासी साफ रखें।`,
        `आज पानी मत दीं — ${precip} मिमी बरखा से खेत पहिले से गीला बा। ${cropHi} के खेत से फालतू पानी निकाले के नाली साफ राखीं।`,
        `आइ पटवन नहि करू — ${precip} मिमी वर्षा सं खेत मे नमी अछि। ${cropHi} खेत सं जल निकासी साफ राखू।`
      );
    } else if (isHowMuch) {
      reply = pickLang(
        `Give only 1 to 1.5 inches light furrow moisture — just darken the ridge soil, never flood. Finish before 7:00 PM.`,
        `सिर्फ 1 से 1.5 इंच बहुत हल्की सिंचाई करें — मेड़ की ऊपरी मिट्टी गीली हो, पानी न भरें। शाम 7 बजे से पहले पूरा करें।`,
        `खाली 1 से 1.5 इंच बहुते हल्का पानी दीं — मेड़ के ऊपरी माटी खाली भींगे, खेत भर के मत छोड़ीं। साँझ 7 बजे से पहिले पूरा करीं।`,
        `मात्र 1 सं 1.5 इंच हल्का पटवन करू — मात्र ऊपरी माटि भीजय, बेसी पानि नहि जमा करू। सांझ 7 बजे सं पहिने पूरा करू।`
      );
    } else if (risk === "CRITICAL_FROST") {
      reply = pickLang(
        `Yes! Apply light irrigation during ${windowStr} (${tMin}°C expected around ${impact}). Moist soil keeps ${crop} (${stage}) warmer overnight.`,
        `हाँ, ${windowStr} के बीच हल्की सिंचाई ज़रूर करें (रात ${impact} पर ${tMin}°C पाले का खतरा है)। नम मिट्टी ${cropHi} को ठंड से बचाती है।`,
        `हाँ, ${windowStr} के बीच हल्का सिंचाई जरूर करीं (रात ${impact} पर ${tMin}°C पाला के डर बा)। नम माटी ${cropHi} के गरम राखेला।`,
        `हँ, ${windowStr} के बीच हल्का पटवन अवश्य करू (राति ${impact} पर ${tMin}°C पालाक खतरा अछि)। भीजल माटि ${cropHi} केँ ठंढ सं बचाबैत अछि।`
      );
    } else {
      reply = pickLang(
        risk === "BLIGHT_WATCH"
          ? `Hold irrigation tonight — humidity is ${rh}% and extra moisture increases blight.`
          : `No emergency frost irrigation needed tonight for ${crop} (${tMin}°C).`,
        risk === "BLIGHT_WATCH"
          ? `आज रात सिंचाई रोकें — नमी पहले से ${rh}% है और अतिरिक्त पानी से झुलसा बढ़ सकता है।`
          : `आज रात ${cropHi} के लिए पाला बचाव सिंचाई की जरूरत नहीं है (${tMin}°C)।`,
        risk === "BLIGHT_WATCH"
          ? `आज साँझ के पानी रोक दीं — हवा में नमी ${rh}% बा आ बेसी पानी से झुलसा रोग बढ़ सकेला।`
          : `आज रात ${cropHi} खातिर पाला बचाव सिंचाई के जरूरत नइखे (${tMin}°C)।`,
        risk === "BLIGHT_WATCH"
          ? `आइ राति पटवन रोकू — नमी ${rh}% अछि आ बेसी पानि सं झुलसा बढ़ि सकैत अछि।`
          : `आइ राति ${cropHi} लेल पालाक कोनो विशेष पटवन नहि चाही (${tMin}°C)।`
      );
    }
    followUps = [
      {
        id: "fu-howmuch",
        label: pickLang("How much water?", "कितना पानी दें?", "कितना पानी दीं?", "कतेक पानि दी?"),
        query: pickLang("How much water should I apply?", "कितना पानी देना है?", "कितना पानी देवे के बा?", "कतेक पानि देबाक अछि?"),
      },
      {
        id: "fu-morning",
        label: pickLang("Next morning step?", "कल सुबह क्या करें?", "काल्ह बिहाने का करीं?", "काल्हि भोर की करू?"),
        query: pickLang("What should I do tomorrow morning?", "कल सुबह क्या करें?", "काल्ह बिहाने का करे के बा?", "काल्हि भोर की करबाक अछि?"),
      },
    ];
  } else if (topic === "fog_blight") {
    reply = pickLang(
      `${fogHrs}h dense fog & ${rh}% RH increases Late Blight risk on ${crop} (${stage}). Skip urea & watering today; inspect leaves at sunrise.`,
      `${fogHrs} घंटे घने कोहरे और ${rh}% नमी से ${cropHi} (${stage}) में झुलसा का खतरा है। आज यूरिया व सिंचाई टालें और सुबह पत्तियां जांचें।`,
      `${fogHrs} घंटा घना कोहरा आ ${rh}% नमी से ${cropHi} में झुलसा रोग के खतरा बा। आज यूरिया आ पानी टाल के बिहाने पत्ता देखीं।`,
      `${fogHrs} घंटा कुहेस आ ${rh}% नमी सं ${cropHi} मे झुलसा रोगक खतरा अछि। आइ यूरिया आ पटवन छोड़ू आ भोर मे पात देखू।`
    );
    followUps = [
      {
        id: "fu-spray",
        label: pickLang("Spray fungicide?", "दवा कब छिड़कें?", "दवाई कब छींटीं?", "दवा कहिया छीटब?"),
        query: pickLang("When should I spray fungicide for blight?", "झुलसा के लिए दवा का छिड़काव कब करें?", "झुलसा के दवाई कब छींटीं?", "झुलसाक दवा कहिया छीटब?"),
      },
      {
        id: "fu-morning",
        label: pickLang("Spot early blight?", "झुलसा कैसे पहचानें?", "झुलसा कइसे चीन्हीं?", "झुलसा कोना चीन्ही?"),
        query: pickLang("How do I spot blight at dawn?", "सुबह झुलसा रोग कैसे पहचानें?", "बिहाने झुलसा कइसे चीन्हीं?", "भोर मे झुलसा कोना चीन्ही?"),
      },
    ];
  } else if (topic === "frost") {
    reply = pickLang(
      `Clear sky & calm wind (${wind} km/h) may drop ${crop} temps to ${tMin}°C around ${impact}. Use light irrigation (${windowStr}) and cover seedlings with dry straw.`,
      `साफ आसमान और कम हवा (${wind} km/h) से ${impact} पर तापमान ${tMin}°C तक गिर सकता है। शाम (${windowStr}) हल्की सिंचाई करें और पौध को पुआल से ढकें।`,
      `आसमान साफ आ हवा कम (${wind} km/h) रहे से ${impact} पर पारा ${tMin}°C ले गिर सकेला। साँझ (${windowStr}) हल्का पानी दीं आ छोटा पौधा पुआल से ढकीं।`,
      `आकाश साफ आ हवा कम (${wind} km/h) रहला सं ${impact} पर तापमान ${tMin}°C धरि खसि सकैत अछि। सांझ (${windowStr}) हल्का पटवन करू आ पौध पर पुआल राखू।`
    );
    followUps = [
      {
        id: "fu-howmuch-frost",
        label: pickLang("How much water?", "कितना पानी दें?", "कितना पानी दीं?", "कतेक पानि दी?"),
        query: pickLang("How much water for frost protection?", "पाले से बचाव के लिए कितना पानी दें?", "पाला से बचावे खातिर कितना पानी दीं?", "पाला सं बचेबाक लेल कतेक पानि दी?"),
      },
      {
        id: "fu-morning-frost",
        label: pickLang("Check frost at dawn?", "सुबह पाला कैसे जांचें?", "बिहाने पाला कइसे जांचीं?", "भोर मे पाला कोना जांचब?"),
        query: pickLang("What to check tomorrow morning?", "कल सुबह पाला कैसे जांचें?", "काल्ह बिहाने पाला कइसे जांचीं?", "काल्हि भोर पाला कोना जांचब?"),
      },
    ];
  } else if (topic === "morning_check") {
    reply = pickLang(
      `Between 7 AM – 9 AM tomorrow, check ${crop} leaf tips for frost curl or dark blight spots, then submit Morning Check in the app.`,
      `कल सुबह 7–9 बजे ${cropHi} की पत्तियों के सिरों पर पाले की सिकुड़न या काले धब्बे देखें, फिर ऐप में Morning Check दर्ज करें।`,
      `काल्ह बिहाने 7 से 9 बजे ${cropHi} के पत्ता पर पाला के सिकुड़न भा काला धब्बा देखीं आ ऐप में सुबह के जांच जरूर भरीं।`,
      `काल्हि भोर 7 सं 9 बजे ${cropHi} खेतक पात पर पाला वा करिया दाग देखू आ ऐप मे भोरुक जांच अवश्य भरू।`
    );
    followUps = [
      {
        id: "fu-leaf-scan",
        label: pickLang("If spots seen?", "धब्बे दिखें तो?", "दाग लउके त?", "दाग देखाय तँ?"),
        query: pickLang("What if I see dark spots on leaves?", "अगर पत्तियों पर काले धब्बे दिखें तो क्या करें?", "अगर पत्ता पर काला दाग लउके त का करीं?", "जँ पात पर करिया दाग देखाय तँ की करू?"),
      },
      {
        id: "fu-urea-am",
        label: pickLang("Urea tomorrow?", "क्या कल यूरिया डालें?", "काल्ह यूरिया छींटीं?", "काल्हि यूरिया छीटब?"),
        query: pickLang("Can I spray urea tomorrow morning?", "क्या कल सुबह यूरिया डाल सकते हैं?", "का काल्ह बिहाने यूरिया छींट सकीला?", "की काल्हि भोर यूरिया छीटि सकैत छी?"),
      },
    ];
  } else {
    reply = pickLang(
      `For ${crop} (${stage}) in ${plot.village || "your village"}, tonight's outlook is ${risk.replace("_", " ")} (${tMin}°C min, ${rh}% RH). Window: ${windowStr}. Ask about irrigation, urea, fog, or morning check.`,
      `${plot.village || "आपके गाँव"} में ${cropHi} (${stage}) के लिए आज रात न्यूनतम ${tMin}°C व नमी ${rh}% है। सही समय: ${windowStr}। सिंचाई, यूरिया या कोहरे पर सवाल पूछें।`,
      `${plot.village || "रउआ गाँव"} में ${cropHi} (${stage}) खातिर आज रात ${tMin}°C ठंड आ ${rh}% नमी बा। सही समय: ${windowStr}। पानी, यूरिया भा कोहरा पर पूछीं।`,
      `${plot.village || "अहाँक गाम"} मे ${cropHi} (${stage}) लेल आइ राति ${tMin}°C आ नमी ${rh}% अछि। सही समय: ${windowStr}। पटवन, यूरिया वा कुहेस पर पूछू।`
    );
    followUps = [
      {
        id: "fu-gen-irr",
        label: pickLang("Irrigation?", "सिंचाई सलाह", "पानी सलाह", "पटवन सलाह"),
        query: pickLang("Should I irrigate tonight?", "क्या आज रात सिंचाई करें?", "का आज रात पानी दीं?", "की आइ राति पटवन करू?"),
      },
      {
        id: "fu-gen-urea",
        label: pickLang("Urea / Spray?", "यूरिया / छिड़काव", "यूरिया / दवाई", "यूरिया / दवा"),
        query: pickLang("Should I spray urea today?", "क्या आज यूरिया छिड़कें?", "का आज यूरिया छींटीं?", "की आइ यूरिया छीटब?"),
      },
    ];
  }

  return { reply, followUps, topic, source: "local" };
}

export async function askFasalSalahChat({
  plot = {},
  evaluation = {},
  messages = [],
  language = "hindi",
}) {
  const remote = await tryFetchBackend("/api/chat", {
    method: "POST",
    body: JSON.stringify({
      plot,
      evaluation,
      messages: messages.map((m) => ({ role: m.role, text: m.text })),
      language,
    }),
  });

  if (remote?.reply) {
    return {
      reply: remote.reply,
      followUps: Array.isArray(remote.followUps) ? remote.followUps : [],
      topic: remote.topic || "general",
      audio: remote.audio || null,
      source: "backend",
    };
  }

  // Slight natural delay in local demo mode for realistic typing indicator
  await new Promise((r) => setTimeout(r, 340));
  return buildLocalMultiTurnReply({ plot, evaluation, messages, language });
}

/**
 * Uploads recorded regional voice audio (Bhojpuri / Maithili / Hindi) to backend ASR + LLM
 * when VITE_API_BASE_URL is configured (e.g., Sarvam AI / Bhashini / Amazon Transcribe + Bedrock).
 */
export async function askFasalSalahAudioUpload({
  audioBlob,
  plot = {},
  evaluation = {},
  messages = [],
  language = "hindi",
}) {
  const base = API_BASE_URL || (import.meta.env.DEV ? "" : null);
  if (base === null || !audioBlob) {
    return { unsupportedLocal: true };
  }
  try {
    const bType = String(audioBlob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
    const ext = bType.includes("mp4") ? "mp4" : bType.includes("ogg") ? "ogg" : "webm";
    const audioBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(audioBlob);
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    const token = getAuthToken();
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`${base}/api/chat-audio`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
      },
      body: JSON.stringify({
        audio_base64: audioBase64,
        media_type: bType,
        filename: `voice-query.${ext}`,
        language,
        plot,
        evaluation,
        messages: messages.map((m) => ({ role: m.role, text: m.text })),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { unsupportedLocal: true };
    return await res.json();
  } catch {
    return { unsupportedLocal: true };
  }
}

