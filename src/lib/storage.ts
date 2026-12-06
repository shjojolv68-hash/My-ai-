import type { MemoryItem, ReminderItem } from "../types.ts";

const MEMORIES_KEY = "mj_memories_v1";
const VOICE_KEY = "mj_voice_v2";
const REMINDERS_KEY = "mj_reminders_v1";

export function loadMemories(): MemoryItem[] {
  try {
    const raw = localStorage.getItem(MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is MemoryItem =>
        Boolean(m) &&
        typeof (m as MemoryItem).id === "string" &&
        typeof (m as MemoryItem).fact === "string"
    );
  } catch {
    return [];
  }
}

export function saveMemories(memories: MemoryItem[]): void {
  try {
    localStorage.setItem(MEMORIES_KEY, JSON.stringify(memories));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeMemory(
  existing: MemoryItem[],
  incoming: Omit<MemoryItem, "id" | "createdAt"> & { id?: string; createdAt?: string }
): MemoryItem[] {
  const normalizedIncoming = incoming.fact.trim().toLowerCase();
  if (!normalizedIncoming) return existing;

  const isDuplicate = existing.some((item) => {
    const norm = item.fact.trim().toLowerCase();
    return norm === normalizedIncoming || norm.includes(normalizedIncoming) || normalizedIncoming.includes(norm);
  });
  if (isDuplicate) return existing;

  const nextItem: MemoryItem = {
    id: incoming.id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fact: incoming.fact.trim(),
    category: incoming.category || "general",
    createdAt: incoming.createdAt || new Date().toISOString(),
  };

  return [nextItem, ...existing];
}

export function loadVoicePreference(): string {
  try {
    return localStorage.getItem(VOICE_KEY) || "aoede";
  } catch {
    return "aoede";
  }
}

export function saveVoicePreference(voiceId: string): void {
  try {
    localStorage.setItem(VOICE_KEY, voiceId);
  } catch {
    // ignore
  }
}

export function loadReminders(): ReminderItem[] {
  try {
    const raw = localStorage.getItem(REMINDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ReminderItem =>
        Boolean(r) &&
        typeof (r as ReminderItem).id === "string" &&
        typeof (r as ReminderItem).text === "string" &&
        typeof (r as ReminderItem).triggerAt === "number"
    );
  } catch {
    return [];
  }
}

export function saveReminders(reminders: ReminderItem[]): void {
  try {
    localStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
  } catch {
    // ignore
  }
}

const WAKE_WORD_KEY = "mj_wake_word_v1";

export function loadWakeWordEnabled(): boolean {
  try {
    const val = localStorage.getItem(WAKE_WORD_KEY);
    return val === null ? true : val === "true";
  } catch {
    return true;
  }
}

export function saveWakeWordEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(WAKE_WORD_KEY, String(enabled));
  } catch {
    // ignore
  }
}
