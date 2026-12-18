import {
  devanagariToPhonetic,
  playAdvisoryAudio,
  stopAdvisoryAudio,
} from "./audioPlayer";

export { devanagariToPhonetic };

export function stopVoicePlayback() {
  stopAdvisoryAudio();
}

export function speakVoiceText(text, { dialect = "hindi", audioUrl = "", mockAudio = false, onEnd, onStatus } = {}) {
  return playAdvisoryAudio({
    id: `voice-${dialect}`,
    audioUrl,
    mockAudio,
    text,
    dialect,
    onEnd,
    onStatus,
  });
}
