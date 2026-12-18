export const PREPAREDNESS_ITEMS = [
  {
    id: "irrigation_before_7pm",
    en: "Light irrigation completed before 7 PM",
    hi: "शाम 7 बजे से पहले हल्की सिंचाई की",
  },
  {
    id: "skipped_urea_today",
    en: "Skipped urea / nitrogen spray today",
    hi: "आज यूरिया का छिड़काव नहीं किया",
  },
  {
    id: "protected_nursery",
    en: "Protected young plants / nursery",
    hi: "पौधों की सुरक्षा की",
  },
];

export const QUICK_ADVISORY_QUESTIONS = [
  {
    id: "urea",
    en: "Should I spray urea tonight?",
    hi: "क्या आज यूरिया छिड़कें?",
  },
  {
    id: "irrigation",
    en: "How much water for light irrigation?",
    hi: "हल्की सिंचाई कितनी करें?",
  },
  {
    id: "fog",
    en: "Is fog safe for my crop?",
    hi: "क्या कोहरा फसल के लिए ठीक है?",
  },
  {
    id: "morning",
    en: "What to do tomorrow morning?",
    hi: "कल सुबह क्या करें?",
  },
];

const CROP_NAMES_HI = {
  Potato: "आलू",
  Mustard: "सरसों",
  Tomato: "टमाटर",
  Peas: "मटर",
};

export function matchSpokenQuestionId(transcript = "") {
  const t = transcript.toLowerCase();
  if (/urea|यूरिया|खाद|spray|छिड़क|nitrogen/.test(t)) return "urea";
  if (/water|irrig|सिंचाई|पानी|कितनी|पाला|frost/.test(t)) return "irrigation";
  if (/fog|कोहरा|कुहेस|blight|झुलसा|नमी/.test(t)) return "fog";
  if (/morning|सुबह|बिहाने|भोर|कल/.test(t)) return "morning";
  return "urea";
}

export function getGroundedAdvisoryAnswer(questionId, plot, evaluation) {
  const crop = plot?.crop_type || "Potato";
  const cropHi = CROP_NAMES_HI[crop] || crop;
  const stage = plot?.growth_stage || "Tuber/Pod";
  const risk = evaluation?.risk_level || "SAFE";
  const precip = Number(evaluation?.precipitation_mm ?? 0);
  const wind = Number(evaluation?.wind_speed_kmh ?? 2.5);
  const fogHrs = Number(evaluation?.consecutive_fog_hours ?? 0);
  const dialect = (plot?.dialect || "hindi").toLowerCase();

  if (dialect === "english") {
    if (questionId === "urea") {
      if (risk !== "SAFE") {
        return `Do NOT spray urea on your ${crop} (${stage}) tonight — ${risk === "CRITICAL_FROST" ? "frost stress" : "high humidity"} makes soft leaves vulnerable. Wait until morning sun clears and temperatures stabilize.`;
      }
      return `Avoid evening nitrogen spraying on ${crop}; wind is ${wind} km/h. Apply balanced foliar nutrients only in calm morning hours (6 AM – 9 AM).`;
    }
    if (questionId === "irrigation") {
      if (precip > 2) {
        return `Skip irrigation today — ${precip} mm rain already keeps soil moist. Focus on clearing field drainage channels for your ${crop}.`;
      }
      if (risk === "CRITICAL_FROST") {
        return `Apply light furrow irrigation (about 1–1.5 inches, just moistening top soil) between 4:30 PM and 6:45 PM. Do not flood ${crop} (${stage}) beds.`;
      }
      return `No frost irrigation is needed tonight for ${crop}. Follow your normal light moisture schedule in the morning or evening.`;
    }
    if (questionId === "fog") {
      if (risk === "BLIGHT_WATCH" || fogHrs >= 4) {
        return `Prolonged dense fog (${fogHrs}h) increases Late Blight risk on ${crop} (${stage}). Avoid urea today and inspect lower leaves at dawn.`;
      }
      return `Short morning mist is low risk right now (${fogHrs}h fog) for your ${crop}. Keep checking leaves if humidity stays above 90%.`;
    }
    return `Tomorrow morning (7 AM – 9 AM), walk your ${crop} plot to check leaf tips for frost curl or dark blight spots. Submit your Morning Check to update village alerts.`;
  }

  if (dialect === "bhojpuri") {
    if (questionId === "urea") {
      return risk !== "SAFE"
        ? `आज ${cropHi} (${stage}) में यूरिया बिल्कुल मत छींटीं — पाला आ नमी से पत्ता कमजोर हो जाला। मौसम साफ होखला के बादे खाद डालीं।`
        : `साँझ के समय ${cropHi} पर यूरिया मत छींटीं (हवा ${wind} km/h बा)। जरूरत होखे त बिहाने शांत हवा में हल्का छिड़काव करीं।`;
    }
    if (questionId === "irrigation") {
      if (precip > 2) {
        return `आज सिंचाई मत करीं — ${precip} मिमी बरखा से खेत में नमी पहिले से बा। ${cropHi} के खेत से पानी निकाले के नाली साफ राखीं।`;
      }
      return risk === "CRITICAL_FROST"
        ? `साँझ 4:30 से 6:45 के बीच ${cropHi} (${stage}) में बहुत हल्का पानी दीं (खाली मेड़ के ऊपरी मिट्टी भींगे)। खेत में पानी भर के मत छोड़ीं।`
        : `आज पाला खातिर सिंचाई के जरूरत नइखे। ${cropHi} में अपना सामान्य समय से हल्का पानी दीं।`;
    }
    if (questionId === "fog") {
      return risk === "BLIGHT_WATCH" || fogHrs >= 4
        ? `पिछला ${fogHrs} घंटा से घना कोहरा से ${cropHi} में झुलसा रोग के खतरा बा। आज यूरिया मत डालीं आ बिहाने पत्ता जरूर देखीं।`
        : `अभी हल्का कोहरा से ${cropHi} के कवनो बड़ खतरा नइखे (${fogHrs} घंटा)। बस नमी 90% से ऊपर रहे त पत्ता जांचत रहीं।`;
    }
    return `काल्ह बिहाने 7 से 9 बजे ${cropHi} के पत्ता पर पाला भा काला धब्बा देखीं। ऐप में सुबह के जांच (Morning Check) जरूर दर्ज करीं।`;
  }

  if (dialect === "maithili") {
    if (questionId === "urea") {
      return risk !== "SAFE"
        ? `आइ ${cropHi} (${stage}) खेत मे यूरिया नहि छीटब — पाला आ नमी सं पात कमजोर भऽ सकैत अछि। धूप निकलला पर मात्र प्रयोग करू।`
        : `सांझ मे ${cropHi} पर यूरिया नहि छीटब (हवा ${wind} km/h अछि)। आवश्यकता भेला पर भोर मे शांत हवा मे छिड़काव करू।`;
    }
    if (questionId === "irrigation") {
      if (precip > 2) {
        return `आइ पटवन नहि करू — ${precip} मिमी वर्षा सं खेत मे नमी अछि। ${cropHi} खेत सं जल निकासी के रास्ता साफ राखू।`;
      }
      return risk === "CRITICAL_FROST"
        ? `सांझ 4:30 सं 6:45 के बीच ${cropHi} (${stage}) मे बहुत हल्का पटवन करू (मात्र ऊपरी माटि भीजय)। खेत मे बेसी पानि नहि जमा करू।`
        : `आइ पाला लेल पटवन के आवश्यकता नहि अछि। ${cropHi} मे सामान्य नियम सं हल्का नमी राखू।`;
    }
    if (questionId === "fog") {
      return risk === "BLIGHT_WATCH" || fogHrs >= 4
        ? `लगातार ${fogHrs} घंटा कुहेस सं ${cropHi} मे झुलसा रोगक खतरा बढ़ल अछि। आइ यूरिया नहि छीटब आ भोर मे पात देखब।`
        : `अखन हल्का कुहेस सं ${cropHi} पर कोनो बड़ संकट नहि अछि (${fogHrs} घंटा)। नमी 90% सं बेसी रहला पर पात देखैत रहू।`;
    }
    return `काल्हि भोर 7 सं 9 बजे ${cropHi} खेतक पात देखू जे पाला वा करिया दाग तँ नहि अछि। ऐप मे भोरुक जांच अवश्य भरू।`;
  }

  // Default Hindi
  if (questionId === "urea") {
    if (risk !== "SAFE") {
      return `आज ${cropHi} (${stage}) में यूरिया बिल्कुल न डालें — ${
        risk === "CRITICAL_FROST" ? "पाला" : "अधिक नमी"
      } के समय यूरिया से पत्तियां कमजोर पड़ती हैं। मौसम खुलने पर ही संतुलित खाद दें।`;
    }
    return `शाम के समय ${cropHi} पर यूरिया का छिड़काव न करें (हवा ${wind} km/h)। जरूरत होने पर सुबह शांत मौसम में हल्का छिड़काव करें।`;
  }
  if (questionId === "irrigation") {
    if (precip > 2) {
      return `आज सिंचाई न करें — ${precip} मिमी बारिश से खेत में नमी पहले से है। ${cropHi} के खेत में जल भराव से बचने के लिए नाली साफ रखें।`;
    }
    if (risk === "CRITICAL_FROST") {
      return `आज शाम 4:30 से 6:45 बजे के बीच ${cropHi} (${stage}) की क्यारियों में बहुत हल्की सिंचाई करें (सिर्फ ऊपरी मिट्टी गीली हो)। खेत में पानी बिल्कुल न भरें।`;
    }
    return `आज रात ${cropHi} के लिए पाला बचाव सिंचाई की जरूरत नहीं है। अपनी सामान्य हल्की सिंचाई का समय बनाए रखें।`;
  }
  if (questionId === "fog") {
    if (risk === "BLIGHT_WATCH" || fogHrs >= 4) {
      return `पिछले ${fogHrs} घंटों के घने कोहरे से ${cropHi} (${stage}) में झुलसा रोग का खतरा बढ़ा है। आज यूरिया न डालें और सुबह निचली पत्तियां जांचें।`;
    }
    return `अभी कम अवधि के कोहरे (${fogHrs} घंटे) से ${cropHi} को बड़ा खतरा नहीं है। यदि नमी 90% से ऊपर रहे तो सुबह पत्तियों की जांच करते रहें।`;
  }
  return `कल सुबह 7 से 9 बजे के बीच ${cropHi} के खेत में पत्तियों पर पाले की सिकुड़न या काले धब्बे देखें। इसके बाद ऐप में Morning Check ज़रूर भरें।`;
}

/**
 * Computes Morning / Afternoon / Evening states for Irrigation & Spraying.
 * Status values: "recommended" | "caution" | "avoid"
 */
export function computeDayWindowSlots(evaluation = {}) {
  const risk = evaluation.risk_level || "SAFE";
  const precip = Number(evaluation.precipitation_mm ?? 0);
  const wind = Number(evaluation.wind_speed_kmh ?? 3.0);
  const blightCo = Boolean(evaluation.blight_co_risk);

  if (precip > 2.0) {
    return [
      {
        id: "morning",
        title: "Morning",
        time: "6 AM – 10 AM",
        irrigation: { status: "avoid", label: "Avoid · न करें" },
        spraying: { status: "avoid", label: "Avoid · न करें" },
      },
      {
        id: "afternoon",
        title: "Afternoon",
        time: "12 PM – 4 PM",
        irrigation: { status: "avoid", label: "Avoid · न करें" },
        spraying: { status: "caution", label: "Caution · रुकें" },
      },
      {
        id: "evening",
        title: "Evening",
        time: "4:30 PM – 6:45 PM",
        irrigation: { status: "avoid", label: "Drainage · जल निकासी" },
        spraying: { status: "avoid", label: "Avoid · न करें" },
      },
    ];
  }

  if (risk === "CRITICAL_FROST") {
    return [
      {
        id: "morning",
        title: "Morning",
        time: "6 AM – 10 AM",
        irrigation: { status: "caution", label: "Caution · रुकें" },
        spraying: { status: "avoid", label: "Avoid · न करें" },
      },
      {
        id: "afternoon",
        title: "Afternoon",
        time: "12 PM – 4 PM",
        irrigation: { status: "caution", label: "Wait · प्रतीक्षा" },
        spraying: {
          status: blightCo || wind > 10 ? "avoid" : "caution",
          label: blightCo || wind > 10 ? "Avoid · न करें" : "Caution · ध्यान",
        },
      },
      {
        id: "evening",
        title: "Evening",
        time: "4:30 PM – 6:45 PM",
        irrigation: { status: "recommended", label: "Recommended · सिंचाई करें" },
        spraying: { status: "avoid", label: "Avoid · न करें" },
      },
    ];
  }

  if (risk === "BLIGHT_WATCH") {
    return [
      {
        id: "morning",
        title: "Morning",
        time: "6 AM – 10 AM",
        irrigation: { status: "caution", label: "Caution · नमी अधिक" },
        spraying: { status: "avoid", label: "Avoid Urea · न करें" },
      },
      {
        id: "afternoon",
        title: "Afternoon",
        time: "12 PM – 4 PM",
        irrigation: { status: "caution", label: "Hold · रोकें" },
        spraying: {
          status: wind > 10 ? "avoid" : "caution",
          label: wind > 10 ? "Windy · न करें" : "Check Fog · जांचें",
        },
      },
      {
        id: "evening",
        title: "Evening",
        time: "4:30 PM – 6:45 PM",
        irrigation: { status: "caution", label: "Skip · न करें" },
        spraying: { status: "avoid", label: "Avoid · न करें" },
      },
    ];
  }

  // SAFE
  const sprayWindBad = wind > 10.0;
  return [
    {
      id: "morning",
      title: "Morning",
      time: "6 AM – 10 AM",
      irrigation: { status: "recommended", label: "Safe · सुरक्षित" },
      spraying: {
        status: sprayWindBad ? "avoid" : "recommended",
        label: sprayWindBad ? "Windy · न करें" : "Safe · सुरक्षित",
      },
    },
    {
      id: "afternoon",
      title: "Afternoon",
      time: "12 PM – 4 PM",
      irrigation: { status: "caution", label: "Midday · कम असर" },
      spraying: { status: "caution", label: "Evap · बचें" },
    },
    {
      id: "evening",
      title: "Evening",
      time: "4:30 PM – 6:45 PM",
      irrigation: { status: "recommended", label: "Safe · सुरक्षित" },
      spraying: {
        status: sprayWindBad ? "avoid" : "recommended",
        label: sprayWindBad ? "Windy · न करें" : "Safe · सुरक्षित",
      },
    },
  ];
}
