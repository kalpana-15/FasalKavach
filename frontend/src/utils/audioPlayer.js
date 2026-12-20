const CONSONANTS = {
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n",
  च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "ny",
  ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n",
  प: "p", फ: "ph", ब: "b", भ: "bh", म: "m",
  य: "y", र: "r", ल: "l", व: "v", श: "sh",
  ष: "sh", स: "s", ह: "h",
  क़: "q", ख़: "kh", ग़: "gh", ज़: "z", ड़: "r", ढ़: "rh", फ़: "f",
};

const VOWELS = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo",
  ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au",
};

const MATRAS = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo",
  "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au",
  "ं": "n", "ँ": "n", "ः": "h",
};

const DIGITS = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
  "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

export function devanagariToPhonetic(text) {
  let out = "";
  const chars = Array.from(String(text || ""));
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];

    if (ch === "।" || ch === "॥") {
      out += ". ";
      continue;
    }
    if (DIGITS[ch]) {
      out += DIGITS[ch];
      continue;
    }
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }
    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      let lookIdx = i + 1;
      if (chars[lookIdx] === "़") {
        const pair = ch + "़";
        if (CONSONANTS[pair]) base = CONSONANTS[pair];
        lookIdx += 1;
      }
      const after = chars[lookIdx] || "";
      if (after === "्") {
        out += base;
        i = lookIdx;
      } else if (MATRAS[after]) {
        out += base + MATRAS[after];
        i = lookIdx;
      } else {
        const isWordEnd = !after || /[\s.,!?;:()\-।]/.test(after);
        out += isWordEnd ? base : base + "a";
        i = lookIdx - 1;
      }
      continue;
    }
    if (MATRAS[ch]) {
      out += MATRAS[ch];
      continue;
    }
    if (ch !== "्" && ch !== "़") {
      out += ch;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

let activeAudioEl = null;
let activeUtterances = [];
let playbackSessionId = 0;
let fallbackTimer = null;
let keepAliveTimer = null;
let progressTimer = null;
let startWatchdogTimer = null;
let chunkEndWatchdogTimer = null;
let startDelayTimer = null;
let cachedVoices = [];

const listeners = new Set();

let currentState = {
  activeId: null,
  isPlaying: false,
  mode: "idle", // "idle" | "audio" | "speech" | "phonetic_fallback" | "unsupported"
  progress: 0, // 0..100 for waveform / progress sync
  message: "",
};

function notifyListeners() {
  const snapshot = { ...currentState };
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function setAudioState(partial) {
  currentState = { ...currentState, ...partial };
  notifyListeners();
}

function refreshVoices() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  try {
    const list = window.speechSynthesis.getVoices() || [];
    if (list.length > 0) {
      cachedVoices = list;
    }
    return cachedVoices.length > 0 ? cachedVoices : list;
  } catch {
    return cachedVoices;
  }
}

// Pre-warm Chrome's async voices list immediately on module load
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  refreshVoices();
  const synth = window.speechSynthesis;
  const handleVoicesChanged = () => {
    refreshVoices();
  };
  if (typeof synth.addEventListener === "function") {
    synth.addEventListener("voiceschanged", handleVoicesChanged);
  } else {
    synth.onvoiceschanged = handleVoicesChanged;
  }
}

export function getAudioPlayerState() {
  return { ...currentState };
}

export function subscribeAudioPlayer(listener) {
  listeners.add(listener);
  listener({ ...currentState });
  return () => listeners.delete(listener);
}

function clearTimers() {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
  if (startWatchdogTimer) {
    clearTimeout(startWatchdogTimer);
    startWatchdogTimer = null;
  }
  if (chunkEndWatchdogTimer) {
    clearTimeout(chunkEndWatchdogTimer);
    chunkEndWatchdogTimer = null;
  }
  if (startDelayTimer) {
    clearTimeout(startDelayTimer);
    startDelayTimer = null;
  }
}

export function stopAdvisoryAudio() {
  playbackSessionId += 1;
  clearTimers();

  if (activeAudioEl) {
    try {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.ontimeupdate = null;
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // Ignore audio cleanup errors
    }
    activeAudioEl = null;
  }

  activeUtterances = [];

  let cancelledActiveSpeech = false;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      const synth = window.speechSynthesis;
      // Only call cancel() when actually speaking/pending/paused so Windows SAPI doesn't eat the next utterance
      if (synth.speaking || synth.pending || synth.paused) {
        synth.cancel();
        cancelledActiveSpeech = true;
      }
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  setAudioState({
    activeId: null,
    isPlaying: false,
    mode: "idle",
    progress: 0,
    message: "",
  });

  return cancelledActiveSpeech;
}

function isRealReachableAudioUrl(url, mockAudio = false) {
  if (mockAudio) return false;
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  // Skip known mock S3 / placeholder URLs that do not host live MP3 files locally
  if (
    trimmed.includes("fasalkavach-voice-advisories.s3") ||
    trimmed.includes("fasalkavach.in/a/") ||
    trimmed.includes("example.com")
  ) {
    return false;
  }

  return /^https?:\/\/|^blob:|^data:audio\//i.test(trimmed);
}

const MALE_VOICE_RE =
  /\b(hemant|madhur|ravi|prabhat|david|mark|george|daniel|james|richard|guy|christopher|eric|stephen|andrew|male|man)\b/i;

const HINDI_FEMALE_NAME_RE =
  /(swara|kalpana|google\s*(हिन्दी|hindi)|ananya|kavya|lekha|priya|aditi|kajal|female|woman|महिला|स्त्री)/i;

const ENGLISH_FEMALE_NAME_RE =
  /(neerja|heera|zira|samantha|hazel|libby|sonia|aria|jenny|ava|emma|female|woman|google\s*uk\s*english\s*female)/i;

function isBraveBrowser() {
  try {
    return typeof navigator !== "undefined" && Boolean(navigator.brave);
  } catch {
    return false;
  }
}

function filterUsableVoices(voices, { preferLocal = false } = {}) {
  if (!voices || voices.length === 0) return [];
  let usable = voices;
  // Brave blocks Google's remote TTS endpoints, causing `Google हिन्दी` / `Google US English`
  // (localService: false) to hang silently without firing onstart/onend.
  if (isBraveBrowser()) {
    const nonGoogleCloud = usable.filter(
      (v) => v.localService || !/^google\b/i.test(v.name || "")
    );
    if (nonGoogleCloud.length > 0) usable = nonGoogleCloud;
  }
  if (preferLocal) {
    const localOnly = usable.filter((v) => v.localService);
    if (localOnly.length > 0) return localOnly;
  }
  return usable;
}

function pickBestVoice(voices, isEnglish, { preferLocal = false } = {}) {
  const searchPool = filterUsableVoices(voices, { preferLocal });
  if (searchPool.length === 0) return null;

  const nonMale = searchPool.filter((v) => !MALE_VOICE_RE.test(v.name || ""));
  const candidates = nonMale.length > 0 ? nonMale : searchPool;

  // Prefer localService voices ahead of cloud voices so playback starts reliably offline/in Brave
  const sortLocalFirst = (arr) =>
    [...arr].sort((a, b) => Number(Boolean(b.localService)) - Number(Boolean(a.localService)));

  if (!isEnglish) {
    const hiVoices = sortLocalFirst(
      candidates.filter((v) => {
        const lang = (v.lang || "").toLowerCase().replace("_", "-");
        return lang.startsWith("hi") || /hindi|हिन्दी/i.test(v.name || "");
      })
    );
    if (hiVoices.length === 0) return null;

    return (
      hiVoices.find((v) => v.localService && HINDI_FEMALE_NAME_RE.test(v.name || "")) ||
      hiVoices.find((v) => v.localService) ||
      hiVoices.find((v) => HINDI_FEMALE_NAME_RE.test(v.name || "")) ||
      hiVoices.find((v) => (v.lang || "").toLowerCase().replace("_", "-") === "hi-in") ||
      hiVoices[0]
    );
  }

  const enVoices = candidates.filter((v) =>
    (v.lang || "").toLowerCase().startsWith("en")
  );
  const enPool = sortLocalFirst(enVoices.length > 0 ? enVoices : candidates);

  return (
    enPool.find(
      (v) =>
        v.localService &&
        ENGLISH_FEMALE_NAME_RE.test(v.name || "") &&
        (v.lang || "").toLowerCase().replace("_", "-") === "en-in"
    ) ||
    enPool.find((v) => v.localService && /neerja|heera|zira|hazel|samantha/i.test(v.name || "")) ||
    enPool.find((v) => v.localService && ENGLISH_FEMALE_NAME_RE.test(v.name || "")) ||
    enPool.find(
      (v) =>
        ENGLISH_FEMALE_NAME_RE.test(v.name || "") &&
        (v.lang || "").toLowerCase().replace("_", "-") === "en-in"
    ) ||
    enPool.find((v) => ENGLISH_FEMALE_NAME_RE.test(v.name || "")) ||
    enPool.find((v) => v.localService) ||
    enPool[0] ||
    null
  );
}

function normalizeForSpeech(text, { isPhonetic = false } = {}) {
  let cleaned = String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[•·]/g, ", ")
    .replace(/[—–]/g, ", ")
    .replace(/~(\d)/g, "$1")
    .replace(/°\s*C\b/gi, isPhonetic ? " degrees Celsius" : " डिग्री सेल्सियस")
    .replace(/\bkm\/h\b/gi, isPhonetic ? " kilometers per hour" : " किलोमीटर प्रति घंटा")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
}

function splitIntoSpeakableChunks(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const parts = cleaned
    .split(/(?<=[।!?]|(?<!\d)\.(?!\d))\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [cleaned];
}

function speakWithWebSpeech({
  sessionId,
  activeId,
  text,
  dialect = "hindi",
  needCancelDelay = false,
  onEnd,
  onStatus,
  onProgress,
}) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    const msg = "Audio playback is not supported on this browser.";
    setAudioState({
      activeId: null,
      isPlaying: false,
      mode: "unsupported",
      progress: 0,
      message: msg,
    });
    onStatus?.({ mode: "unsupported", message: msg });
    onEnd?.();
    return;
  }

  const synth = window.speechSynthesis;
  const isEnglish = String(dialect || "hindi").toLowerCase() === "english";

  const launchStage = ({ forcePhonetic = false, preferLocal = false } = {}) => {
    if (playbackSessionId !== sessionId) return;

    const voices = refreshVoices();
    const hiVoice = pickBestVoice(voices, false, { preferLocal });
    const enVoice = pickBestVoice(voices, true, { preferLocal });

    // If voices loaded and no usable Hindi voice exists (e.g. Windows without Hindi pack or Brave blocking Google TTS),
    // immediately speak phonetic Hinglish with a local female English voice synchronously in the click handler.
    const usePhonetic =
      forcePhonetic || (!isEnglish && voices.length > 0 && !hiVoice);

    const prepared = normalizeForSpeech(text, { isPhonetic: isEnglish || usePhonetic });
    const spokenText = usePhonetic ? devanagariToPhonetic(prepared) : prepared;
    const chunks = splitIntoSpeakableChunks(spokenText);

    if (chunks.length === 0) {
      stopAdvisoryAudio();
      onEnd?.();
      return;
    }

    const mode = usePhonetic ? "phonetic_fallback" : "speech";
    const chosenVoice = isEnglish || usePhonetic ? enVoice : hiVoice;

    setAudioState({
      activeId,
      isPlaying: true,
      mode,
      progress: 5,
      message: "",
    });

    onStatus?.({
      mode,
      voiceName: chosenVoice?.name || "System Default",
      message: "",
    });

    clearTimers();

    // Keep Chrome/Edge SpeechSynthesis alive for longer multi-sentence advisories
    keepAliveTimer = setInterval(() => {
      if (playbackSessionId !== sessionId) return;
      if (synth.paused) synth.resume();
    }, 3000);

    let tick = 5;
    progressTimer = setInterval(() => {
      if (playbackSessionId !== sessionId) return;
      tick = Math.min(95, tick + 4);
      setAudioState({ progress: tick });
      onProgress?.(tick);
    }, 300);

    const triggerDesktopFallback = () => {
      if (playbackSessionId !== sessionId) return;
      if (synth.speaking || synth.pending) {
        try {
          synth.cancel();
        } catch {
          // Ignore
        }
      }
      if (!preferLocal) {
        launchStage({
          forcePhonetic: !isEnglish && !pickBestVoice(refreshVoices(), false, { preferLocal: true }),
          preferLocal: true,
        });
      } else if (!usePhonetic && !isEnglish) {
        launchStage({ forcePhonetic: true, preferLocal: true });
      } else {
        stopAdvisoryAudio();
        onEnd?.();
      }
    };

    const speakChunkAt = (index) => {
      if (playbackSessionId !== sessionId) return;
      if (index >= chunks.length) {
        onProgress?.(100);
        stopAdvisoryAudio();
        onEnd?.();
        return;
      }

      const latestVoices = refreshVoices();
      const targetVoice =
        isEnglish || usePhonetic
          ? pickBestVoice(latestVoices, true, { preferLocal })
          : pickBestVoice(latestVoices, false, { preferLocal });
      const targetLang = targetVoice?.lang || (isEnglish || usePhonetic ? "en-IN" : "hi-IN");

      const chunkText = chunks[index];
      const utterance = new SpeechSynthesisUtterance(chunkText);
      utterance.lang = targetLang;
      utterance.rate = 0.92;
      utterance.pitch = 1.06;
      if (targetVoice) {
        utterance.voice = targetVoice;
      }

      activeUtterances.push(utterance);

      const chunkPct = Math.round(((index + 1) / chunks.length) * 100);
      const chunkStartMs = Date.now();
      let started = false;

      if (startWatchdogTimer) clearTimeout(startWatchdogTimer);
      if (chunkEndWatchdogTimer) clearTimeout(chunkEndWatchdogTimer);

      if (index === 0) {
        startWatchdogTimer = setTimeout(() => {
          if (playbackSessionId !== sessionId || started) return;
          triggerDesktopFallback();
        }, 1200);
      }

      // Safety timeout in case the browser speech engine drops `onend`
      const maxChunkMs = Math.max(9000, chunkText.length * 220);
      chunkEndWatchdogTimer = setTimeout(() => {
        if (playbackSessionId !== sessionId) return;
        speakChunkAt(index + 1);
      }, maxChunkMs);

      utterance.onstart = () => {
        started = true;
        if (startWatchdogTimer) {
          clearTimeout(startWatchdogTimer);
          startWatchdogTimer = null;
        }
      };

      utterance.onend = () => {
        if (startWatchdogTimer) {
          clearTimeout(startWatchdogTimer);
          startWatchdogTimer = null;
        }
        if (chunkEndWatchdogTimer) {
          clearTimeout(chunkEndWatchdogTimer);
          chunkEndWatchdogTimer = null;
        }
        if (playbackSessionId !== sessionId) return;

        // Detect Windows SAPI silent-skip when an English voice finishes Devanagari in < 220ms
        const elapsed = Date.now() - chunkStartMs;
        if (index === 0 && !isEnglish && !usePhonetic && chunkText.length > 6 && elapsed < 220) {
          launchStage({ forcePhonetic: true, preferLocal: true });
          return;
        }

        tick = Math.max(tick, Math.min(98, chunkPct));
        setAudioState({ progress: tick });
        onProgress?.(tick);
        speakChunkAt(index + 1);
      };

      utterance.onerror = () => {
        if (startWatchdogTimer) {
          clearTimeout(startWatchdogTimer);
          startWatchdogTimer = null;
        }
        if (chunkEndWatchdogTimer) {
          clearTimeout(chunkEndWatchdogTimer);
          chunkEndWatchdogTimer = null;
        }
        if (playbackSessionId !== sessionId) return;
        if (index === 0 && (!preferLocal || (!usePhonetic && !isEnglish))) {
          triggerDesktopFallback();
          return;
        }
        if (index + 1 < chunks.length) {
          speakChunkAt(index + 1);
        } else {
          stopAdvisoryAudio();
          onEnd?.();
        }
      };

      synth.speak(utterance);
      if (synth.paused) {
        try {
          synth.resume();
        } catch {
          // Ignore resume errors
        }
      }
    };

    speakChunkAt(0);
  };

  if (needCancelDelay) {
    startDelayTimer = setTimeout(() => {
      launchStage();
    }, 35);
  } else {
    launchStage();
  }
}

const neuralTtsCache = new Map();

function base64ToObjectUrl(b64, contentType = "audio/wav") {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: contentType }));
}

async function fetchBackendNeuralAudioUrl(text, dialect = "hindi") {
  const apiBase = (
    (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_API_BASE_URL) ||
    ""
  ).replace(/\/+$/, "");
  if (!apiBase) return "";
  const normDialect = String(dialect || "hindi").toLowerCase();
  const key = `${normDialect}::${text}`;
  if (neuralTtsCache.has(key)) return neuralTtsCache.get(key);

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 14000) : null;
  try {
    const resp = await fetch(`${apiBase}/api/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, dialect: normDialect }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    if (!data?.audio_base64) return "";
    const url = base64ToObjectUrl(data.audio_base64, data.content_type || "audio/wav");
    if (neuralTtsCache.size > 30) {
      const oldestKey = neuralTtsCache.keys().next().value;
      const oldestUrl = neuralTtsCache.get(oldestKey);
      if (oldestUrl) URL.revokeObjectURL(oldestUrl);
      neuralTtsCache.delete(oldestKey);
    }
    neuralTtsCache.set(key, url);
    return url;
  } catch {
    return "";
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function playHtml5AudioUrl({
  url,
  sessionId,
  id,
  onEnd,
  onStatus,
  onProgress,
  onFallback,
}) {
  try {
    const audio = new Audio(url);
    activeAudioEl = audio;

    setAudioState({
      activeId: id,
      isPlaying: true,
      mode: "audio",
      progress: 2,
      message: "",
    });
    onStatus?.({ mode: "audio", message: "" });

    audio.ontimeupdate = () => {
      if (playbackSessionId !== sessionId) return;
      if (audio.duration && Number.isFinite(audio.duration)) {
        const pct = Math.round((audio.currentTime / audio.duration) * 100);
        setAudioState({ progress: pct });
        onProgress?.(pct);
      }
    };

    audio.onended = () => {
      if (playbackSessionId !== sessionId) return;
      onProgress?.(100);
      stopAdvisoryAudio();
      onEnd?.();
    };

    audio.onerror = onFallback;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(onFallback);
    }
    return true;
  } catch {
    onFallback();
    return false;
  }
}

/**
 * Triple-engine global audio playback helper.
 * 1. Stops any currently playing audio globally.
 * 2. Uses HTML5 Audio when a real reachable audio URL is provided.
 * 3. Otherwise requests realistic human neural TTS from backend /api/tts (Gemini / Edge Neural).
 * 4. Falls back seamlessly to Web Speech API (rate = 0.92) if offline or backend TTS fails.
 */
export function playAdvisoryAudio({
  id = "default",
  audioUrl = "",
  mockAudio = false,
  text = "",
  dialect = "hindi",
  onEnd,
  onStatus,
  onProgress,
} = {}) {
  // Toggle off if the same control is clicked while active
  if (currentState.isPlaying && currentState.activeId === id) {
    stopAdvisoryAudio();
    onEnd?.();
    return false;
  }

  const cancelledPriorSpeech = stopAdvisoryAudio();
  const sessionId = playbackSessionId;

  const cleanText = String(text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const tryUrl = isRealReachableAudioUrl(audioUrl, mockAudio);

  const fallbackToSpeech = () => {
    if (playbackSessionId !== sessionId) return;
    activeAudioEl = null;
    if (cleanText) {
      speakWithWebSpeech({
        sessionId,
        activeId: id,
        text: cleanText,
        dialect,
        needCancelDelay: cancelledPriorSpeech,
        onEnd,
        onStatus,
        onProgress,
      });
    } else {
      const msg = "Audio playback is unavailable right now.";
      stopAdvisoryAudio();
      setAudioState({ mode: "unsupported", message: msg });
      onStatus?.({ mode: "unsupported", message: msg });
      onEnd?.();
    }
  };

  if (tryUrl && typeof Audio !== "undefined") {
    playHtml5AudioUrl({
      url: audioUrl,
      sessionId,
      id,
      onEnd,
      onStatus,
      onProgress,
      onFallback: fallbackToSpeech,
    });
    return true;
  }

  if (!cleanText) {
    onEnd?.();
    return false;
  }

  // Request realistic human neural TTS from backend /api/tts before falling back to robotic browser speech
  if (typeof Audio !== "undefined" && typeof fetch !== "undefined") {
    setAudioState({
      activeId: id,
      isPlaying: true,
      mode: "audio",
      progress: 5,
      message: "Preparing natural voice...",
    });
    onStatus?.({ mode: "audio", message: "Preparing natural voice..." });

    fetchBackendNeuralAudioUrl(cleanText, dialect).then((neuralUrl) => {
      if (playbackSessionId !== sessionId) return;
      if (!neuralUrl) {
        fallbackToSpeech();
        return;
      }
      playHtml5AudioUrl({
        url: neuralUrl,
        sessionId,
        id,
        onEnd,
        onStatus,
        onProgress,
        onFallback: fallbackToSpeech,
      });
    });
    return true;
  }

  fallbackToSpeech();
  return true;
}
