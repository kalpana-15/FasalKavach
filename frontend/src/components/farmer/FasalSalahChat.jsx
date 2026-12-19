import React, { useEffect, useRef, useState } from "react";
import {
  History,
  Leaf,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  askFasalSalahAudioUpload,
  askFasalSalahChat,
  buildGreetingMessage,
} from "../../services/api";
import {
  playAdvisoryAudio,
  stopAdvisoryAudio,
  subscribeAudioPlayer,
} from "../../utils/audioPlayer";

const CHAT_STORAGE_KEY = "fasalkavach_chat_v1";
const CHAT_HISTORY_KEY = "fasalkavach_chat_history_v1";
const MINI_WAVE = [36, 72, 94, 52, 82, 44, 76, 40];

const LANG_OPTIONS = [
  { id: "hindi", label: "हिंदी" },
  { id: "bhojpuri", label: "भोजपुरी" },
  { id: "maithili", label: "मैथिली" },
  { id: "english", label: "EN" },
];

function loadPlotChat(plotId) {
  if (!plotId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw);
    return Array.isArray(all?.[plotId]) && all[plotId].length > 0 ? all[plotId] : null;
  } catch {
    return null;
  }
}

function savePlotChat(plotId, messages) {
  if (!plotId || typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[plotId] = messages.slice(-40);
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

function loadPlotHistorySessions(plotId) {
  if (!plotId || typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw);
    return Array.isArray(all?.[plotId]) ? all[plotId] : [];
  } catch {
    return [];
  }
}

function savePlotHistorySessions(plotId, sessions) {
  if (!plotId || typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(CHAT_HISTORY_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[plotId] = sessions.slice(0, 15);
    localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSessionTime(iso) {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Saved";
  }
}

export default function FasalSalahChat({
  activePlot,
  evaluation = {},
  dialect = "hindi",
}) {
  const plotId = activePlot?.plot_id || "default";

  const [chatLang, setChatLang] = useState(dialect || "hindi");
  const [messages, setMessages] = useState(() => {
    const saved = loadPlotChat(plotId);
    return saved || [buildGreetingMessage(activePlot, evaluation, dialect)];
  });
  const [historySessions, setHistorySessions] = useState(() =>
    loadPlotHistorySessions(plotId)
  );
  const [showHistory, setShowHistory] = useState(false);

  const [inputText, setInputText] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [micHint, setMicHint] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [listeningMic, setListeningMic] = useState(false);

  const [audioState, setAudioState] = useState({
    activeId: null,
    isPlaying: false,
    mode: "idle",
    progress: 0,
    message: "",
  });

  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const liveTranscriptRef = useRef("");
  const prevPlotRef = useRef(plotId);

  useEffect(() => subscribeAudioPlayer(setAudioState), []);

  useEffect(() => {
    setChatLang(dialect || "hindi");
  }, [dialect, plotId]);

  // Switch stored thread + history cleanly when farmer changes plot
  useEffect(() => {
    if (prevPlotRef.current !== plotId) {
      prevPlotRef.current = plotId;
      stopAdvisoryAudio();
      recognitionRef.current?.abort?.();
      const saved = loadPlotChat(plotId);
      setMessages(saved || [buildGreetingMessage(activePlot, evaluation, dialect)]);
      setHistorySessions(loadPlotHistorySessions(plotId));
      setShowHistory(false);
      setInputText("");
      setInterimTranscript("");
      setMicHint("");
      setIsTyping(false);
    }
  }, [plotId, activePlot, evaluation, dialect]);

  useEffect(() => {
    savePlotChat(plotId, messages);
  }, [plotId, messages]);

  useEffect(() => {
    savePlotHistorySessions(plotId, historySessions);
  }, [plotId, historySessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isTyping, interimTranscript]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort?.();
      } catch {
        // Ignore cleanup errors
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const archiveCurrentSessionIfNeeded = (msgsToArchive) => {
    const firstUser = msgsToArchive.find((m) => m.role === "user");
    if (!firstUser) return;
    const session = {
      id: `hist-${Date.now()}`,
      title: firstUser.text,
      dialect: chatLang,
      messageCount: msgsToArchive.length,
      updatedAt: new Date().toISOString(),
      messages: msgsToArchive,
    };
    setHistorySessions((prev) => [session, ...prev].slice(0, 15));
  };

  const sendMessage = async (rawText, { speakReply = false } = {}) => {
    const trimmed = String(rawText || "").trim();
    if (!trimmed || isTyping) return;

    stopAdvisoryAudio();
    setMicHint("");
    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      text: trimmed,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputText("");
    setInterimTranscript("");
    setIsTyping(true);

    const res = await askFasalSalahChat({
      plot: activePlot,
      evaluation,
      messages: nextHistory,
      language: chatLang,
    });

    const botMsg = {
      id: `bot-${Date.now() + 1}`,
      role: "bot",
      topic: res.topic || "general",
      text: res.reply,
      followUps: res.followUps || [],
      audio: res.audio || null,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, botMsg]);
    setIsTyping(false);

    if (speakReply) {
      playAdvisoryAudio({
        id: botMsg.id,
        audioUrl: botMsg.audio?.audio_url || "",
        mockAudio: Boolean(botMsg.audio?.mock_audio ?? true),
        text: botMsg.text,
        dialect: chatLang,
      });
    }
  };

  const handleSubmitForm = (e) => {
    e.preventDefault();
    sendMessage(inputText);
  };

  const handleNewChat = () => {
    stopAdvisoryAudio();
    archiveCurrentSessionIfNeeded(messages);
    const greeting = buildGreetingMessage(activePlot, evaluation, chatLang);
    setMessages([greeting]);
    savePlotChat(plotId, [greeting]);
    setInputText("");
    setInterimTranscript("");
    setMicHint("");
    setShowHistory(false);
  };

  const handleLoadHistorySession = (session) => {
    stopAdvisoryAudio();
    archiveCurrentSessionIfNeeded(messages);
    setMessages(session.messages);
    if (session.dialect) setChatLang(session.dialect);
    setShowHistory(false);
  };

  const handleDeleteHistorySession = (sessionId, e) => {
    e.stopPropagation();
    setHistorySessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  const handleDialectChange = (nextLang) => {
    setChatLang(nextLang);
    // Refresh initial greeting cleanly if no user questions have been asked yet
    const hasUserMsg = messages.some((m) => m.role === "user");
    if (!hasUserMsg) {
      setMessages([buildGreetingMessage(activePlot, evaluation, nextLang)]);
    }
  };

  const stopActiveMic = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // Ignore
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    setListeningMic(false);
  };

  const tryMediaRecorderFallback = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicHint(
        "Voice mic requires HTTPS or localhost in Chrome/Edge. Tap a quick chip or type below."
      );
      setListeningMic(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data?.size > 0) chunks.push(ev.data);
      };

      setMicHint("Listening (up to 6s)... Tap mic again to send now.");

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setListeningMic(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 400) {
          setMicHint("No clear audio captured. Speak near the microphone and try again.");
          return;
        }
        setMicHint("Analyzing your voice with FasalKavach AI...");
        setIsTyping(true);
        const res = await askFasalSalahAudioUpload({
          audioBlob: blob,
          plot: activePlot,
          evaluation,
          messages,
          language: chatLang,
        });
        setIsTyping(false);
        setMicHint("");

        if (res?.unsupportedLocal) {
          setMicHint(
            res?.message ||
              "Could not transcribe voice right now. Check internet/login or type your question below."
          );
          return;
        }
        if (res?.transcript && res?.reply) {
          const userMsg = {
            id: `user-${Date.now()}`,
            role: "user",
            text: res.transcript,
            createdAt: new Date().toISOString(),
          };
          const botMsg = {
            id: `bot-${Date.now() + 1}`,
            role: "bot",
            topic: res.topic || "general",
            text: res.reply,
            followUps: res.followUps || [],
            audio: res.audio || null,
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, userMsg, botMsg]);
          playAdvisoryAudio({
            id: botMsg.id,
            audioUrl: botMsg.audio?.audio_url || "",
            mockAudio: Boolean(botMsg.audio?.mock_audio ?? true),
            text: botMsg.text,
            dialect: chatLang,
          });
        }
      };

      recorder.start();
      setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 6000);
    } catch {
      setListeningMic(false);
      setMicHint(
        "Microphone access is blocked on HTTP Wi-Fi links. Use localhost or HTTPS to speak directly, or tap a chip below."
      );
    }
  };

  const handleSpeakVoiceInput = () => {
    if (listeningMic) {
      stopActiveMic();
      return;
    }
    if (isTyping) return;

    stopAdvisoryAudio();
    setMicHint("");
    setInterimTranscript("");
    liveTranscriptRef.current = "";

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setMicHint(
        "Mobile/Wi-Fi browsers block the microphone on plain http:// IP URLs. Open on http://localhost:5173 (laptop) or via an https:// tunnel (ngrok / cloudflared) on your phone."
      );
      return;
    }

    const SpeechRec =
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRec) {
      setListeningMic(true);
      tryMediaRecorderFallback();
      return;
    }

    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = chatLang === "english" ? "en-IN" : "hi-IN";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      let handledEnd = false;
      setListeningMic(true);

      rec.onresult = (event) => {
        const combined = Array.from(event.results || [])
          .map((res) => res?.[0]?.transcript || "")
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        liveTranscriptRef.current = combined;
        setInterimTranscript(combined);
      };

      rec.onerror = (ev) => {
        handledEnd = true;
        setInterimTranscript("");
        liveTranscriptRef.current = "";

        // Brave & some privacy Chromium builds strip Web Speech keys and throw "network".
        // Automatically fall back to MediaRecorder -> /api/chat-audio.
        if (ev?.error === "network" || ev?.error === "service-not-allowed") {
          setListeningMic(true);
          tryMediaRecorderFallback();
          return;
        }

        setListeningMic(false);
        if (ev?.error === "not-allowed") {
          setMicHint(
            "Microphone permission denied. Click the lock/mic icon in the address bar and allow Microphone access."
          );
        } else if (ev?.error === "no-speech") {
          setMicHint("No speech detected — tap the mic and speak clearly near your microphone.");
        } else if (ev?.error === "audio-capture") {
          setMicHint("No working microphone device found on this laptop/phone.");
        } else {
          setMicHint(
            `Voice input unavailable (${ev?.error || "error"}). Try Chrome/Edge or type below.`
          );
        }
      };

      rec.onend = () => {
        if (handledEnd) return;
        handledEnd = true;
        setListeningMic(false);
        const cleanSpoken = liveTranscriptRef.current.trim();
        liveTranscriptRef.current = "";
        setInterimTranscript("");
        if (cleanSpoken) {
          sendMessage(cleanSpoken, { speakReply: true });
        }
      };

      rec.start();
    } catch {
      setListeningMic(false);
      setMicHint("Could not start microphone in this browser. Tap a chip or type your question.");
    }
  };

  const lastBotIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "bot") return i;
    }
    return -1;
  })();

  return (
    <section className="w-full max-w-full bg-white rounded-2xl border border-[#E5E7EB] shadow-sm flex flex-col md:h-[540px] md:overflow-hidden">
      {/* Compact Chat Header + Dialect Pill + History & New Chat */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-[#E5E7EB] bg-gradient-to-r from-[#DFF2DB]/55 to-[#FFF7EB]/60 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0F5E2E] text-white flex items-center justify-center shrink-0">
              <Leaf className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-extrabold text-[#0F2E1A] truncate">
                Fasal Salah · Crop Chat
              </h2>
              <p className="text-[11px] text-[#2E8B57] font-semibold truncate">
                {activePlot?.crop_type} ({activePlot?.growth_stage}) · {activePlot?.village}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              title="Chat History / पुरानी बातचीत"
              className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 transition ${
                showHistory
                  ? "bg-[#0F5E2E] border-[#0F5E2E] text-white"
                  : "bg-white hover:bg-[#DFF2DB] border-[#E5E7EB] text-[#0F5E2E]"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">History</span>
              {historySessions.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    showHistory
                      ? "bg-white/20 text-white"
                      : "bg-[#DFF2DB] text-[#0F5E2E]"
                  }`}
                >
                  {historySessions.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="New Chat / नई बातचीत"
              className="min-h-[38px] px-2.5 rounded-lg bg-white hover:bg-[#DFF2DB] border border-[#E5E7EB] text-xs font-bold text-[#0F5E2E] inline-flex items-center gap-1 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>
        </div>

        {/* Compact Regional Dialect Switcher */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {LANG_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleDialectChange(opt.id)}
              className={`shrink-0 min-h-[30px] px-2.5 rounded-full text-[11px] font-bold font-devanagari transition ${
                chatLang === opt.id
                  ? "bg-[#0F5E2E] text-white"
                  : "bg-white/80 text-[#475569] border border-[#E5E7EB] hover:bg-[#DFF2DB]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Collapsible Chat History Panel */}
      {showHistory && (
        <div className="border-b border-[#E5E7EB] bg-[#FFF7EB]/70 px-3 sm:px-4 py-3 space-y-2 max-h-56 overflow-y-auto touch-scroll shrink-0">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold text-[#0F2E1A] font-devanagari">
              Saved Conversations · पुरानी बातचीत ({historySessions.length})
            </p>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="p-1 text-[#475569] hover:text-[#0F2E1A]"
              aria-label="Close history"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {historySessions.length === 0 ? (
            <p className="text-xs text-[#475569]">
              No archived chats yet. Start a conversation and tap &ldquo;New&rdquo; to save it here.
            </p>
          ) : (
            <div className="space-y-1.5">
              {historySessions.map((sess) => (
                <div
                  key={sess.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleLoadHistorySession(sess)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleLoadHistorySession(sess);
                  }}
                  className="w-full rounded-xl bg-white hover:bg-[#DFF2DB]/60 border border-[#E5E7EB] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F2E1A] truncate font-devanagari">
                      {sess.title}
                    </p>
                    <p className="text-[10px] text-[#475569]">
                      {formatSessionTime(sess.updatedAt)} · {sess.messageCount} msgs · {sess.dialect}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteHistorySession(sess.id, e)}
                    aria-label="Delete session"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#E8503E] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Scrollable Thread */}
      <div className="flex-1 overflow-y-auto touch-scroll px-3 sm:px-4 py-3 space-y-3 pb-36 md:pb-3 bg-[#F8FBF9]">
        {messages.map((msg, idx) => {
          const isBot = msg.role === "bot";
          const isSpeakingThis =
            audioState.isPlaying && audioState.activeId === msg.id;
          const showFollowUps =
            isBot &&
            idx === lastBotIndex &&
            !isTyping &&
            Array.isArray(msg.followUps) &&
            msg.followUps.length > 0;

          if (!isBot) {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] sm:max-w-[76%] break-words rounded-2xl rounded-br-sm bg-[#0F5E2E] text-white px-3.5 py-2 text-xs sm:text-sm font-medium font-devanagari shadow-sm leading-relaxed">
                  {msg.text}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="space-y-2 min-w-0">
              <div className="flex items-start gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-[#DFF2DB] border border-[#2E8B57]/30 text-[#0F5E2E] flex items-center justify-center shrink-0 mt-0.5">
                  <Leaf className="w-3.5 h-3.5" />
                </span>

                <div className="min-w-0 max-w-[85%] sm:max-w-[80%] break-words rounded-2xl rounded-tl-sm bg-[#FFF7EB] border border-[#FEC84B]/55 px-3.5 py-2.5 shadow-sm space-y-2">
                  <p className="text-xs sm:text-sm text-[#0F2E1A] font-devanagari leading-relaxed">
                    {msg.text}
                  </p>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        playAdvisoryAudio({
                          id: msg.id,
                          audioUrl: msg.audio?.audio_url || "",
                          mockAudio: Boolean(msg.audio?.mock_audio ?? true),
                          text: msg.text,
                          dialect: chatLang,
                        })
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition shrink-0 ${
                        isSpeakingThis
                          ? "bg-[#E8503E] text-white"
                          : "bg-white hover:bg-[#DFF2DB] border border-[#2E8B57]/30 text-[#0F5E2E]"
                      }`}
                    >
                      {isSpeakingThis ? (
                        <Square className="w-3 h-3" />
                      ) : (
                        <Volume2 className="w-3 h-3" />
                      )}
                      <span className="font-devanagari">
                        {isSpeakingThis ? "Stop / रोकें" : "Listen / सुनें"}
                      </span>
                    </button>

                    {isSpeakingThis && (
                      <div className="flex items-center gap-1 h-4">
                        {MINI_WAVE.map((h, wIdx) => (
                          <span
                            key={wIdx}
                            style={{
                              height: `${Math.max(
                                28,
                                (h + (audioState.progress % 31) + wIdx * 11) % 96
                              )}%`,
                            }}
                            className="w-1 rounded-full bg-[#2E8B57] animate-pulse transition-all duration-200"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Contextual One-Tap Follow-Up Chips (horizontal scroll on mobile) */}
              {showFollowUps && (
                <div className="pl-9 flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {msg.followUps.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => sendMessage(chip.query || chip.label)}
                      className="shrink-0 min-h-[38px] px-3 py-1.5 rounded-full bg-[#DFF2DB]/85 hover:bg-[#DFF2DB] border border-[#2E8B57]/35 text-xs font-bold text-[#0F5E2E] font-devanagari whitespace-nowrap transition"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Live Voice Interim Bubble */}
        {listeningMic && (
          <div className="flex justify-end">
            <div className="max-w-[84%] rounded-2xl rounded-br-sm bg-[#2E8B57]/15 border border-[#2E8B57]/35 text-[#0F5E2E] px-3.5 py-2 text-xs font-semibold font-devanagari animate-pulse">
              {interimTranscript || "सुन रहे हैं... बोलें / Listening..."}
            </div>
          </div>
        )}

        {/* Subtle 3-Dot Typing Indicator */}
        {isTyping && (
          <div className="flex items-start gap-2">
            <span className="w-7 h-7 rounded-full bg-[#DFF2DB] border border-[#2E8B57]/30 text-[#0F5E2E] flex items-center justify-center shrink-0">
              <Leaf className="w-3.5 h-3.5" />
            </span>
            <div className="rounded-2xl rounded-tl-sm bg-[#FFF7EB] border border-[#FEC84B]/55 px-3.5 py-2.5 inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#2E8B57] animate-bounce [animation-delay:-0.2s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#2E8B57] animate-bounce [animation-delay:-0.1s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#2E8B57] animate-bounce" />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} className="scroll-mb-36 md:scroll-mb-4" />
      </div>

      {/* Static Fixed Mobile Bottom Input Dock (Mic + Text Input + Send) */}
      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 md:static bg-white border-t border-[#E5E7EB] shadow-[0_-6px_18px_-8px_rgba(15,46,26,0.14)] md:shadow-none shrink-0 md:rounded-b-2xl">
        {/* Inline Mic/Audio Helper Notice */}
        {(micHint || (audioState.mode === "unsupported" && audioState.message)) && (
          <div className="px-3.5 py-1.5 bg-[#FFF7EB] border-b border-[#FEC84B]/50 text-[11px] font-medium text-[#92400E] flex items-center justify-between gap-2">
            <span>{micHint || audioState.message}</span>
            {micHint && (
              <button
                type="button"
                onClick={() => setMicHint("")}
                className="text-[#92400E] font-bold shrink-0"
              >
                ×
              </button>
            )}
          </div>
        )}

        <form
          onSubmit={handleSubmitForm}
          className="w-full max-w-full px-3 py-2 sm:px-3.5 md:py-2.5 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={handleSpeakVoiceInput}
            aria-label={listeningMic ? "Stop listening" : "Speak in regional language"}
            title="Speak / बोलकर पूछें"
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full text-white flex items-center justify-center shrink-0 shadow-sm transition ${
              listeningMic
                ? "bg-[#E8503E] animate-pulse"
                : "bg-[#2E8B57] hover:bg-[#0F5E2E]"
            }`}
          >
            {listeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              listeningMic
                ? "Listening... / सुन रहे हैं..."
                : "Ask crop question... / सवाल लिखें"
            }
            className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F8FBF9] px-3 text-base text-[#0F2E1A] placeholder:text-slate-400 font-devanagari focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2E8B57]"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isTyping}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] px-3 sm:px-3.5 rounded-xl bg-[#0F5E2E] hover:bg-[#2E8B57] text-white font-bold inline-flex items-center justify-center gap-1 shrink-0 transition disabled:opacity-45"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline text-xs">Send</span>
          </button>
        </form>
      </div>
    </section>
  );
}
