import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, SlidersHorizontal } from "lucide-react";
import { TalkingAvatar, type AudioLevels } from "./components/TalkingAvatar.tsx";
import { SettingsDrawer } from "./components/SettingsDrawer.tsx";
import { ActionOverlay } from "./components/ActionOverlay.tsx";
import { VoiceAudioEngine } from "./lib/audio.ts";
import { useWakeLock } from "./hooks/useWakeLock.ts";
import { useWakeWord } from "./hooks/useWakeWord.ts";
import {
  loadMemories,
  loadReminders,
  loadVoicePreference,
  loadWakeWordEnabled,
  mergeMemory,
  saveMemories,
  saveReminders,
  saveVoicePreference,
  saveWakeWordEnabled,
} from "./lib/storage.ts";
import type {
  AppLaunchAction,
  CallState,
  LinkAction,
  MemoryItem,
  ReminderItem,
  VoiceOption,
  YoutubeAction,
} from "./types.ts";

const DEFAULT_VOICES: VoiceOption[] = [
  { id: "aoede", display_name: "Aoede", description: "Breezy, light, relaxed conversational voice" },
  { id: "achernar", display_name: "Achernar", description: "Soft, calm, soothing voice" },
  { id: "kore", display_name: "Kore", description: "Clear, grounded, composed tone" },
  { id: "leda", display_name: "Leda", description: "Soft, gentle, intimate voice" },
  { id: "zephyr", display_name: "Zephyr", description: "Bright, warm, energetic tone" },
];

const SILENCE_NUDGE_MS = 20_000;
const SILENCE_END_AFTER_NUDGE_MS = 15_000;

const IDLE_LEVELS: AudioLevels = {
  userLevel: 0,
  aiLevel: 0,
  isAiPlaying: false,
};

function playSoftReminderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [523.25, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.7);
    });

    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch {
    // ignore audio chime errors
  }
}

export default function App() {
  const [callState, setCallState] = useState<CallState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadReminders());
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [selectedVoice, setSelectedVoice] = useState<string>(() => loadVoicePreference());
  const [wakeWordEnabled, setWakeWordEnabled] = useState<boolean>(() =>
    loadWakeWordEnabled()
  );

  const [youtubeAction, setYoutubeAction] = useState<YoutubeAction | null>(null);
  const [appAction, setAppAction] = useState<AppLaunchAction | null>(null);
  const [linkAction, setLinkAction] = useState<LinkAction | null>(null);
  const [dueReminderText, setDueReminderText] = useState<string | null>(null);

  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission
  );

  const audioEngineRef = useRef<VoiceAudioEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const transcriptRef = useRef<string[]>([]);
  const memoriesRef = useRef<MemoryItem[]>(memories);
  const callStateRef = useRef<CallState>(callState);

  const lastActivityAtRef = useRef<number>(Date.now());
  const silenceNudgedRef = useRef<boolean>(false);
  const silenceNudgedAtRef = useRef<number>(0);

  useWakeLock(true);

  useEffect(() => {
    memoriesRef.current = memories;
    saveMemories(memories);
  }, [memories]);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    fetch("/api/voices")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { voices?: VoiceOption[] } | null) => {
        if (data?.voices && data.voices.length > 0) {
          setVoices(data.voices);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      setReminders((prev) => {
        let changed = false;
        const next = prev.map((rem) => {
          if (!rem.fired && now >= rem.triggerAt) {
            changed = true;
            playSoftReminderChime();
            setDueReminderText(rem.text);
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
              try {
                new Notification("MJ", { body: rem.text });
              } catch {
                // ignore
              }
            }
            return { ...rem, fired: true };
          }
          return rem;
        });
        return changed ? next : prev;
      });
    };

    checkReminders();
    const timer = setInterval(checkReminders, 5000);
    return () => clearInterval(timer);
  }, []);

  const extractTranscriptMemories = useCallback(async () => {
    const joined = transcriptRef.current.join("\n").trim();
    transcriptRef.current = [];
    if (joined.length < 24) return;

    try {
      const resp = await fetch("/api/memories/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: joined,
          existingMemories: memoriesRef.current.map((m) => m.fact),
        }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        memories?: Array<{ fact: string; category: string }>;
      };
      if (data.memories && data.memories.length > 0) {
        setMemories((prev) => {
          let updated = prev;
          for (const item of data.memories!) {
            updated = mergeMemory(updated, item);
          }
          return updated;
        });
      }
    } catch {
      // ignore extraction errors
    }
  }, []);

  const stopCall = useCallback(
    (nextState: CallState = "idle", errText: string | null = null) => {
      if (wsRef.current) {
        const ws = wsRef.current;
        wsRef.current = null;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
      }

      if (audioEngineRef.current) {
        audioEngineRef.current.destroy();
        audioEngineRef.current = null;
      }

      silenceNudgedRef.current = false;
      setCallState(nextState);
      setErrorMessage(errText);
      void extractTranscriptMemories();
    },
    [extractTranscriptMemories]
  );

  useEffect(() => {
    return () => {
      if (wsRef.current) wsRef.current.close();
      if (audioEngineRef.current) audioEngineRef.current.destroy();
    };
  }, []);

  const startCall = useCallback(
    async (startReason: "manual" | "wake_word" = "manual") => {
      if (callStateRef.current === "connecting" || callStateRef.current === "active") {
        return;
      }

      setErrorMessage(null);
      setCallState("connecting");
      transcriptRef.current = [];
      lastActivityAtRef.current = Date.now();
      silenceNudgedRef.current = false;

      const engine = new VoiceAudioEngine();
      audioEngineRef.current = engine;
      engine.prepareFromGesture();

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
      wsRef.current = ws;

      let liveReady = false;
      const connectTimeout = setTimeout(() => {
        if (wsRef.current === ws && !liveReady) {
          stopCall("error", "Connection timed out. Tap to try again.");
        }
      }, 12000);

      ws.onopen = () => {
        const nowStr = new Date().toLocaleString(undefined, {
          weekday: "long",
          hour: "numeric",
          minute: "2-digit",
        });
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

        ws.send(
          JSON.stringify({
            type: "start",
            startReason,
            memories: memoriesRef.current,
            voiceName: selectedVoice,
            localTime: nowStr,
            timezone: tz,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === "ready") {
          liveReady = true;
          clearTimeout(connectTimeout);
          lastActivityAtRef.current = Date.now();
          silenceNudgedRef.current = false;
          setCallState("active");
          setErrorMessage(null);
          return;
        }

        if (msg.type === "audio" && typeof msg.data === "string") {
          lastActivityAtRef.current = Date.now();
          audioEngineRef.current?.enqueueOutputAudio(msg.data);
          return;
        }

        if (msg.type === "interrupted") {
          lastActivityAtRef.current = Date.now();
          silenceNudgedRef.current = false;
          audioEngineRef.current?.interruptOutput();
          return;
        }

        if (msg.type === "inputTranscript" && typeof msg.text === "string") {
          lastActivityAtRef.current = Date.now();
          silenceNudgedRef.current = false;
          transcriptRef.current.push(`Sojol: ${msg.text}`);
          return;
        }

        if (msg.type === "outputTranscript" && typeof msg.text === "string") {
          lastActivityAtRef.current = Date.now();
          transcriptRef.current.push(`MJ: ${msg.text}`);
          return;
        }

        if (msg.type === "memory_saved" && msg.memory) {
          const mem = msg.memory as MemoryItem;
          setMemories((prev) => mergeMemory(prev, mem));
          return;
        }

        if (msg.type === "action_youtube") {
          setYoutubeAction({
            songName: String(msg.songName || ""),
            videoId: typeof msg.videoId === "string" ? msg.videoId : null,
            title: String(msg.title || msg.songName || "YouTube"),
            searchUrl: String(msg.searchUrl || "https://www.youtube.com"),
            intentUrl: String(msg.intentUrl || "https://www.youtube.com"),
          });
          return;
        }

        if (msg.type === "action_app") {
          setAppAction({
            id: String(msg.id || `app_${Date.now()}`),
            label: String(msg.label || "App"),
            intentUrl: String(msg.intentUrl || ""),
            fallbackUrl:
              typeof msg.fallbackUrl === "string" ? msg.fallbackUrl : null,
            expiresAt: Date.now() + 10_000,
          });
          return;
        }

        if (msg.type === "action_link" && typeof msg.url === "string") {
          setLinkAction({
            url: msg.url,
            label: typeof msg.label === "string" ? msg.label : msg.url,
          });
          return;
        }

        if (msg.type === "action_search_links" && Array.isArray(msg.links)) {
          const first = msg.links[0] as { url?: string; title?: string } | undefined;
          if (first?.url) {
            setLinkAction({
              url: first.url,
              label: first.title || first.url,
            });
          }
          return;
        }

        if (msg.type === "action_reminder" && typeof msg.text === "string") {
          const rem: ReminderItem = {
            id: String(msg.id || `rem_${Date.now()}`),
            text: msg.text,
            triggerAt:
              typeof msg.triggerAt === "number" ? msg.triggerAt : Date.now() + 300_000,
            timeLabel: String(msg.timeLabel || "Soon"),
            fired: false,
          };
          setReminders((prev) => [rem, ...prev]);
          if (typeof Notification !== "undefined" && Notification.permission === "default") {
            Notification.requestPermission()
              .then((p) => setNotifPermission(p))
              .catch(() => {});
          }
          return;
        }

        if (msg.type === "action_end_call") {
          stopCall("idle", null);
          return;
        }

        if (msg.type === "error") {
          clearTimeout(connectTimeout);
          const text =
            typeof msg.message === "string"
              ? msg.message
              : "Connection lost. Tap to call again.";
          stopCall("error", text);
          return;
        }

        if (msg.type === "ended") {
          clearTimeout(connectTimeout);
          stopCall("idle", null);
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
        if (wsRef.current === ws) {
          stopCall("error", "Connection lost. Tap to call MJ again.");
        }
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        if (wsRef.current === ws && callStateRef.current !== "idle") {
          stopCall("idle", null);
        }
      };

      await new Promise((resolve) => setTimeout(resolve, 120));

      if (wsRef.current !== ws) return;

      try {
        await engine.startMicCapture((base64Pcm) => {
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN && liveReady) {
            ws.send(JSON.stringify({ type: "audio", data: base64Pcm }));
          }
        });
      } catch (err) {
        clearTimeout(connectTimeout);
        const msg =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Microphone permission is needed to talk to MJ."
            : "Couldn't access your microphone.";
        stopCall("error", msg);
      }
    },
    [selectedVoice, stopCall]
  );

  // 20s silence check-in ("আছো সজল?") + 15s auto-end back to wake-word mode
  useEffect(() => {
    if (callState !== "active") return;

    const timer = setInterval(() => {
      const engine = audioEngineRef.current;
      const ws = wsRef.current;
      if (!engine || !ws || ws.readyState !== WebSocket.OPEN) return;

      const { userLevel, isAiPlaying } = engine.getLevels();
      const now = Date.now();

      if (userLevel > 0.08) {
        lastActivityAtRef.current = now;
        silenceNudgedRef.current = false;
        return;
      }

      if (isAiPlaying) {
        lastActivityAtRef.current = now;
        return;
      }

      const silentFor = now - lastActivityAtRef.current;
      if (!silenceNudgedRef.current && silentFor >= SILENCE_NUDGE_MS) {
        silenceNudgedRef.current = true;
        silenceNudgedAtRef.current = now;
        ws.send(JSON.stringify({ type: "silence_nudge" }));
        return;
      }

      if (
        silenceNudgedRef.current &&
        now - silenceNudgedAtRef.current >= SILENCE_END_AFTER_NUDGE_MS
      ) {
        stopCall("idle", null);
      }
    }, 500);

    return () => clearInterval(timer);
  }, [callState, stopCall]);

  const isInCall = callState === "connecting" || callState === "active";

  const wakeWord = useWakeWord({
    enabled: wakeWordEnabled,
    paused: isInCall || drawerOpen,
    onWakeWord: () => {
      void startCall("wake_word");
    },
  });

  // Silently unlock wake-word SpeechRecognition on first interaction if browser delayed it
  useEffect(() => {
    if (!wakeWordEnabled || !wakeWord.needsActivation || isInCall) return;
    const unlock = () => {
      wakeWord.activateFromGesture();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [wakeWordEnabled, wakeWord.needsActivation, isInCall, wakeWord]);

  const handleCallToggle = () => {
    if (isInCall) {
      stopCall("idle", null);
    } else {
      wakeWord.stopNow();
      void startCall("manual");
    }
  };

  const getLevels = useCallback((): AudioLevels => {
    if (!audioEngineRef.current) {
      return IDLE_LEVELS;
    }
    return audioEngineRef.current.getLevels();
  }, []);

  const handleRequestNotifications = async () => {
    if (typeof Notification === "undefined") return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // ignore
    }
  };

  const handleSelectVoice = (voiceId: string) => {
    setSelectedVoice(voiceId);
    saveVoicePreference(voiceId);
  };

  const handleToggleWakeWord = () => {
    setWakeWordEnabled((prev) => {
      const next = !prev;
      saveWakeWordEnabled(next);
      return next;
    });
  };

  return (
    <main className="relative h-dvh w-full mj-rich-backdrop text-white overflow-hidden flex flex-col justify-between pt-safe pb-safe select-none">
      {/* Top bar: centered MJ wordmark + tiny subtle corner settings/memory icon */}
      <header className="relative flex items-center justify-center px-6 pt-3 pb-2 z-20">
        <h1 className="text-[15px] font-extralight tracking-[0.34em] text-white/85 pl-[0.34em]">
          MJ
        </h1>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Memories and Settings"
          className="absolute right-3 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-white/35 hover:text-white/80 transition-colors duration-200"
        >
          <SlidersHorizontal className="w-[17px] h-[17px] stroke-[1.4]" />
        </button>
      </header>

      {/* Center: MJ's clean avatar portrait (no facial reactions) */}
      <section className="flex-1 flex flex-col items-center justify-center px-6 relative z-10">
        <TalkingAvatar callState={callState} getLevels={getLevels} />

        {errorMessage && (
          <p
            role="alert"
            className="mt-5 text-xs font-light text-white/65 text-center max-w-[260px] leading-relaxed"
          >
            {errorMessage}
          </p>
        )}
      </section>

      {/* Bottom: Single compact round call button (icon only, no label) */}
      <footer className="flex items-center justify-center pb-8 pt-2 z-20">
        <button
          type="button"
          onClick={handleCallToggle}
          aria-label={isInCall ? "End call" : "Start call"}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition-all duration-200 active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
            isInCall
              ? "bg-[#E53935]/90 hover:bg-[#E53935] text-white shadow-[0_0_32px_rgba(229,57,53,0.28)]"
              : "bg-white/[0.11] hover:bg-white/[0.18] text-white/90 border border-white/10"
          }`}
        >
          {isInCall ? (
            <PhoneOff className="w-5 h-5 stroke-[1.6]" />
          ) : (
            <Phone className="w-5 h-5 stroke-[1.6]" />
          )}
        </button>
      </footer>

      {/* Voice-triggered auto-playing YouTube + App launch + link & reminder overlays */}
      <ActionOverlay
        youtubeAction={youtubeAction}
        onDismissYoutube={() => setYoutubeAction(null)}
        appAction={appAction}
        onDismissApp={() => setAppAction(null)}
        linkAction={linkAction}
        onDismissLink={() => setLinkAction(null)}
        dueReminderText={dueReminderText}
        onDismissReminder={() => setDueReminderText(null)}
      />

      {/* Memories & Settings overlay */}
      <SettingsDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        memories={memories}
        onDeleteMemory={(id) =>
          setMemories((prev) => prev.filter((item) => item.id !== id))
        }
        onClearMemories={() => setMemories([])}
        voices={voices}
        selectedVoice={selectedVoice}
        onSelectVoice={handleSelectVoice}
        reminders={reminders}
        onDeleteReminder={(id) =>
          setReminders((prev) => prev.filter((item) => item.id !== id))
        }
        notificationPermission={notifPermission}
        onRequestNotifications={handleRequestNotifications}
        isCallActive={isInCall}
        wakeWordEnabled={wakeWordEnabled}
        wakeWordSupported={wakeWord.supported}
        onToggleWakeWord={handleToggleWakeWord}
      />
    </main>
  );
}
