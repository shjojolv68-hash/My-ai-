export type CallState = "idle" | "connecting" | "active" | "error";

export type EmotionTag =
  | "happy"
  | "laugh"
  | "surprised"
  | "curious"
  | "caring"
  | "neutral";

export interface MemoryItem {
  id: string;
  fact: string;
  category: string;
  createdAt: string;
}

export interface ReminderItem {
  id: string;
  text: string;
  triggerAt: number;
  timeLabel: string;
  fired?: boolean;
}

export interface VoiceOption {
  id: string;
  display_name: string;
  description: string;
}

export interface YoutubeAction {
  songName: string;
  videoId: string | null;
  title: string;
  searchUrl: string;
  intentUrl: string;
}

export interface AppLaunchAction {
  id: string;
  label: string;
  intentUrl: string;
  fallbackUrl: string | null;
  expiresAt: number;
}

export interface LinkAction {
  url: string;
  label: string;
}
