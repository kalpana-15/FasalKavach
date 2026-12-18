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

async function tryFetchBackend(path, options = {}) {
  if (!API_BASE_URL) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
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

export async function runRiskEvaluation({ plot, deltaLocal, simulatorOverride, allPlots, clusterOffsets }) {
  const remote = await tryFetchBackend("/api/evaluate", {
    method: "POST",
    body: JSON.stringify({
      plot,
      plot_id: plot.plot_id,
      delta_local: deltaLocal,
      simulator_override: simulatorOverride,
    }),
  });
  if (remote?.evaluation) return remote;
  return evaluateLocalSimulation(plot, deltaLocal, simulatorOverride, allPlots, clusterOffsets);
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

export async function analyzeLeafPhoto({ imageBase64, mediaType, filename, cropType, demoHint }) {
  const remote = await tryFetchBackend("/api/leaf-triage", {
    method: "POST",
    body: JSON.stringify({
      image_base64: imageBase64,
      media_type: mediaType,
      filename,
      crop_type: cropType,
      demo_hint: demoHint,
    }),
  });
  if (remote?.diagnosis) return remote;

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
