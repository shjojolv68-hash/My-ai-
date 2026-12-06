import { useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import type { MemoryItem, ReminderItem, VoiceOption } from "../types.ts";

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  onDeleteMemory: (id: string) => void;
  onClearMemories: () => void;
  voices: VoiceOption[];
  selectedVoice: string;
  onSelectVoice: (voiceId: string) => void;
  reminders: ReminderItem[];
  onDeleteReminder: (id: string) => void;
  notificationPermission: NotificationPermission | "unsupported";
  onRequestNotifications: () => void;
  isCallActive: boolean;
  wakeWordEnabled: boolean;
  wakeWordSupported: boolean;
  onToggleWakeWord: () => void;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return "Today";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

export function SettingsDrawer({
  isOpen,
  onClose,
  memories,
  onDeleteMemory,
  onClearMemories,
  voices,
  selectedVoice,
  onSelectVoice,
  reminders,
  onDeleteReminder,
  notificationPermission,
  onRequestNotifications,
  isCallActive,
  wakeWordEnabled,
  wakeWordSupported,
  onToggleWakeWord,
}: SettingsDrawerProps) {
  const [activeTab, setActiveTab] = useState<"memories" | "settings">("memories");
  const [confirmClear, setConfirmClear] = useState(false);

  if (!isOpen) return null;

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    setConfirmClear(false);
    onClearMemories();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0c091a]/95 backdrop-blur-xl flex flex-col pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="Memories and Settings"
    >
      <div className="w-full max-w-lg mx-auto flex flex-col flex-1 min-h-0 px-6">
        {/* Top bar */}
        <div className="flex items-center justify-between py-4">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab("memories");
                setConfirmClear(false);
              }}
              className={`min-h-[44px] text-sm font-light tracking-wide transition-colors whitespace-nowrap shrink-0 ${
                activeTab === "memories"
                  ? "text-white"
                  : "text-white/40 hover:text-white/70"
              }`}
            >
              Memories
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("settings");
                setConfirmClear(false);
              }}
              className={`min-h-[44px] text-sm font-light tracking-wide transition-colors whitespace-nowrap shrink-0 ${
                activeTab === "settings"
                  ? "text-white"
                  : "text-white/40 hover:text-white/70"
              }`}
            >
              Settings
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] flex items-center justify-end text-white/50 hover:text-white transition-colors"
          >
            <X className="w-5 h-5 stroke-[1.5]" />
          </button>
        </div>

        <div className="h-px bg-white/[0.08] w-full" />

        {/* Content */}
        <div className="flex-1 overflow-y-auto py-6">
          {activeTab === "memories" ? (
            <div className="flex flex-col">
              {memories.length === 0 ? (
                <p className="text-sm font-light text-white/45 leading-relaxed pt-8">
                  Nothing saved yet. MJ will quietly remember things you share as you talk.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between pb-4">
                    <span className="text-xs font-light text-white/40 tabular-nums">
                      {memories.length} {memories.length === 1 ? "memory" : "memories"}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearClick}
                      className={`min-h-[44px] px-2 text-xs font-light transition-colors whitespace-nowrap shrink-0 ${
                        confirmClear
                          ? "text-rose-400"
                          : "text-white/40 hover:text-white/80"
                      }`}
                    >
                      {confirmClear ? "Tap again to delete all" : "Delete all"}
                    </button>
                  </div>

                  <ul className="divide-y divide-white/[0.06]">
                    {memories.map((memory) => {
                      const dateLabel = formatShortDate(memory.createdAt);
                      return (
                        <li
                          key={memory.id}
                          className="py-4 flex items-start justify-between gap-4"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-light text-white/90 leading-relaxed">
                              {memory.fact}
                            </p>
                            <div className="mt-1.5 flex items-center gap-2 text-xs font-light text-white/35">
                              <span className="capitalize">{memory.category || "general"}</span>
                              {dateLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{dateLabel}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => onDeleteMemory(memory.id)}
                            aria-label="Delete memory"
                            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/25 hover:text-rose-400 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4 stroke-[1.5]" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-10">
              {/* Hands-free wake word */}
              <section>
                <h2 className="text-xs font-normal tracking-wide text-white/45 mb-3">
                  Hands-Free
                </h2>

                <div className="flex items-center justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <div className="text-sm font-light text-white/85">
                      Wake word listening
                    </div>
                    <div className="text-xs font-light text-white/35 mt-0.5">
                      {wakeWordSupported
                        ? 'Say "MJ" or "এমজে" while the app is open'
                        : "Wake word detection is unavailable in this browser"}
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={wakeWordEnabled && wakeWordSupported}
                    disabled={!wakeWordSupported}
                    onClick={onToggleWakeWord}
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-30 ${
                      wakeWordEnabled && wakeWordSupported
                        ? "bg-white/85"
                        : "bg-white/15"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-black transition-transform duration-200 ${
                        wakeWordEnabled && wakeWordSupported
                          ? "translate-x-6"
                          : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* Voice selection */}
              <section>
                <div className="flex items-baseline justify-between mb-3">
                  <h2 className="text-xs font-normal tracking-wide text-white/45">
                    Voice
                  </h2>
                  {isCallActive && (
                    <span className="text-xs font-light text-white/35">
                      Applies on next call
                    </span>
                  )}
                </div>

                <ul className="divide-y divide-white/[0.06]">
                  {voices.map((voice) => {
                    const selected = voice.id === selectedVoice;
                    return (
                      <li key={voice.id}>
                        <button
                          type="button"
                          onClick={() => onSelectVoice(voice.id)}
                          className="w-full min-h-[52px] py-3 flex items-center justify-between gap-4 text-left transition-colors"
                        >
                          <div className="min-w-0">
                            <div
                              className={`text-sm font-light ${
                                selected ? "text-white" : "text-white/70"
                              }`}
                            >
                              {voice.display_name}
                            </div>
                            {voice.description && (
                              <div className="text-xs font-light text-white/35 truncate mt-0.5">
                                {voice.description}
                              </div>
                            )}
                          </div>
                          {selected && (
                            <Check className="w-4 h-4 text-white/85 stroke-[1.5] shrink-0" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* Notifications & Reminders */}
              <section>
                <h2 className="text-xs font-normal tracking-wide text-white/45 mb-3">
                  Reminders
                </h2>

                <div className="flex items-center justify-between py-2">
                  <span className="text-sm font-light text-white/75">
                    Browser notifications
                  </span>

                  {notificationPermission === "granted" ? (
                    <span className="text-xs font-light text-white/45">Enabled</span>
                  ) : notificationPermission === "unsupported" ? (
                    <span className="text-xs font-light text-white/35">Unavailable</span>
                  ) : notificationPermission === "denied" ? (
                    <span className="text-xs font-light text-white/35">
                      Blocked in browser
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={onRequestNotifications}
                      className="min-h-[44px] px-3 text-xs font-light text-white/85 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      Enable
                    </button>
                  )}
                </div>

                {reminders.length > 0 && (
                  <ul className="mt-3 divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {reminders.map((rem) => (
                      <li
                        key={rem.id}
                        className="py-3 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-light text-white/85 truncate">
                            {rem.text}
                          </p>
                          <p className="text-xs font-light text-white/35 mt-0.5">
                            {rem.fired ? "Triggered" : rem.timeLabel}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteReminder(rem.id)}
                          aria-label="Remove reminder"
                          className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/25 hover:text-rose-400 transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4 stroke-[1.5]" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
