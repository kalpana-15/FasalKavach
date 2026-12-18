let activeUtterances = [];
let playbackSessionId = 0;
let fallbackTimer = null;
let keepAliveTimer = null;

// Pre-warm voices list early so getVoices() is populated on first click
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", () => {
    window.speechSynthesis.getVoices();
  });
}

export function stopVoicePlayback() {
  playbackSessionId += 1;
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  activeUtterances = [];
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
    }
  }
}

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
    const next = chars[i + 1] || "";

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
      // Handle nukta (़) if present right after consonant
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
        // Omit inherent 'a' at word end for natural Hinglish pronunciation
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

function splitIntoSpeakableChunks(text) {
  const cleaned = String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];

  const parts = cleaned
    .split(/(?<=[।!?]|(?<!\d)\.(?!\d))\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [cleaned];
}

function pickVoice(voices, langPrefix) {
  if (!voices.length) return null;
  return (
    voices.find((v) => v.lang.toLowerCase() === `${langPrefix}-in`) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
    null
  );
}

export function speakVoiceText(text, { dialect = "hindi", onEnd, onStatus } = {}) {
  stopVoicePlayback();
  if (!text) {
    onEnd?.();
    return;
  }

  const sessionId = playbackSessionId;
  const isEnglish = dialect === "english";

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onStatus?.({ mode: "unsupported", message: "Browser speech synthesis is not supported here." });
    fallbackTimer = setTimeout(() => {
      if (playbackSessionId === sessionId) onEnd?.();
    }, 4000);
    return;
  }

  const synth = window.speechSynthesis;
  const voices = synth.getVoices() || [];
  const hiVoice = pickVoice(voices, "hi");
  const enVoice = pickVoice(voices, "en") || voices[0] || null;

  // If browser has voices loaded but NO Hindi voice, transliterate Devanagari so
  // English TTS reads 100% of the transcript instead of silently skipping Hindi words.
  const usePhoneticFallback = !isEnglish && voices.length > 0 && !hiVoice;
  const spokenText = usePhoneticFallback ? devanagariToPhonetic(text) : text;
  const chunks = splitIntoSpeakableChunks(spokenText);

  if (chunks.length === 0) {
    onEnd?.();
    return;
  }

  if (usePhoneticFallback) {
    onStatus?.({
      mode: "phonetic_fallback",
      voiceName: enVoice?.name || "Default Voice",
      message: "Reading phonetic transcript (no Hindi voice pack found in this browser).",
    });
  } else {
    onStatus?.({
      mode: isEnglish ? "english" : "hindi_native",
      voiceName: (isEnglish ? enVoice : hiVoice)?.name || "System Default",
      message: "",
    });
  }

  const targetVoice = isEnglish || usePhoneticFallback ? enVoice : hiVoice;
  const targetLang = isEnglish || usePhoneticFallback ? "en-IN" : "hi-IN";

  keepAliveTimer = setInterval(() => {
    if (playbackSessionId !== sessionId) return;
    if (synth.paused) synth.resume();
  }, 4000);

  const speakChunkAt = (index) => {
    if (playbackSessionId !== sessionId) return;
    if (index >= chunks.length) {
      stopVoicePlayback();
      onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = targetLang;
    utterance.rate = usePhoneticFallback ? 0.88 : 0.92;
    utterance.pitch = 1.0;
    if (targetVoice) utterance.voice = targetVoice;

    activeUtterances.push(utterance);

    utterance.onend = () => {
      if (playbackSessionId !== sessionId) return;
      speakChunkAt(index + 1);
    };
    utterance.onerror = () => {
      if (playbackSessionId !== sessionId) return;
      if (index + 1 < chunks.length) {
        speakChunkAt(index + 1);
      } else {
        stopVoicePlayback();
        onEnd?.();
      }
    };

    // Call speak() synchronously on first chunk to preserve browser user-gesture activation
    synth.speak(utterance);
  };

  speakChunkAt(0);
}
