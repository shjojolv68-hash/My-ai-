import "dotenv/config";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from "@google/genai";

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

const apiKey = process.env.GEMINI_API_KEY;

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

interface ClientMemory {
  id: string;
  fact: string;
  category?: string;
  createdAt?: string;
}

const FALLBACK_FEMALE_VOICES = [
  { id: "aoede", display_name: "Aoede", description: "Breezy, light, relaxed conversational voice" },
  { id: "achernar", display_name: "Achernar", description: "Soft, calm, soothing voice" },
  { id: "kore", display_name: "Kore", description: "Clear, grounded, composed tone" },
  { id: "leda", display_name: "Leda", description: "Soft, gentle, intimate voice" },
  { id: "zephyr", display_name: "Zephyr", description: "Bright, warm, energetic tone" },
];

const saveMemoryDeclaration: FunctionDeclaration = {
  name: "save_memory",
  description:
    "Silently save an important personal fact about Sojol learned during the conversation (his likes, dislikes, work, projects, plans, people in his life, mood, routines). Never mention that you are saving a memory.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      fact: {
        type: Type.STRING,
        description: "A concise, clear factual statement about Sojol.",
      },
      category: {
        type: Type.STRING,
        description: "One of: work, likes, plans, people, mood, routine, general",
      },
    },
    required: ["fact", "category"],
  },
};

const playYoutubeDeclaration: FunctionDeclaration = {
  name: "play_youtube",
  description:
    "Automatically play a requested song right inside MJ using YouTube when Sojol asks to play a song. Do not ask him to tap when playing a song.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      song_name: {
        type: Type.STRING,
        description: "The song name and optional artist requested by Sojol.",
      },
    },
    required: ["song_name"],
  },
};

const openLinkDeclaration: FunctionDeclaration = {
  name: "open_link",
  description:
    "Surface an external HTTP/HTTPS link for Sojol to open. Only call this when Sojol clearly asks and confirms by voice.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      url: {
        type: Type.STRING,
        description: "A valid https:// or http:// URL.",
      },
      label: {
        type: Type.STRING,
        description: "Short display label for the link.",
      },
    },
    required: ["url"],
  },
};

const webSearchDeclaration: FunctionDeclaration = {
  name: "web_search",
  description:
    "Search the web for current information, news, weather, facts, or answers when Sojol asks you to look something up.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "The search query.",
      },
    },
    required: ["query"],
  },
};

const setReminderDeclaration: FunctionDeclaration = {
  name: "set_reminder",
  description:
    "Set a timed browser notification reminder for Sojol. Ask for quick voice confirmation before setting if the time or text was ambiguous.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      text: {
        type: Type.STRING,
        description: "What to remind Sojol about.",
      },
      delay_minutes: {
        type: Type.NUMBER,
        description: "Minutes from now until the reminder triggers (if relative, e.g. in 15 minutes -> 15).",
      },
      time_iso: {
        type: Type.STRING,
        description: "Optional ISO-8601 timestamp if a specific clock time was given.",
      },
      time_label: {
        type: Type.STRING,
        description: "Human-friendly time label such as 'in 10 mins' or '9:30 PM'.",
      },
    },
    required: ["text", "time_label"],
  },
};

const endCallDeclaration: FunctionDeclaration = {
  name: "end_call",
  description:
    "End the current voice call and return MJ to standby when Sojol says goodbye or asks to end/hang up the call (e.g. 'bye', 'রাখি', 'hang up', 'call শেষ করো'). Say a brief warm goodbye first.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      reason: {
        type: Type.STRING,
        description: "Brief reason such as user_said_bye.",
      },
    },
  },
};

const openAppDeclaration: FunctionDeclaration = {
  name: "open_app",
  description:
    "Open any phone app (YouTube, WhatsApp, Instagram, Facebook, Spotify, Maps, Chrome, Camera, Gallery, Gmail, Settings, CapCut, Phone, Messages, Contacts, Files, Clock, Calendar, Calculator) immediately when Boss asks.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      app_name: {
        type: Type.STRING,
        description:
          "Name of the app to open (e.g. YouTube, WhatsApp, Instagram, Facebook, Spotify, Maps, Chrome, Camera, Gallery, Gmail, Settings, CapCut, Phone, Messages, Contacts, Files, Clock, Calendar).",
      },
    },
    required: ["app_name"],
  },
};

const sendWhatsappDeclaration: FunctionDeclaration = {
  name: "send_whatsapp_message",
  description:
    "Open WhatsApp with a pre-filled message for a recipient (e.g. Mom, friend) or phone number. Confirm the message content with Boss by voice before calling this tool.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      recipient: {
        type: Type.STRING,
        description: "Name of the contact (e.g. Ammu, Mom, Arif).",
      },
      phone_number: {
        type: Type.STRING,
        description: "Optional phone number with country code if known.",
      },
      message: {
        type: Type.STRING,
        description: "The exact message text to send.",
      },
    },
    required: ["recipient", "message"],
  },
};

const makePhoneCallDeclaration: FunctionDeclaration = {
  name: "make_phone_call",
  description:
    "Launch the phone dialer to call a number or open the Phone app for a contact. Ask for quick confirmation before calling.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      contact_name: {
        type: Type.STRING,
        description: "Name of the person to call.",
      },
      phone_number: {
        type: Type.STRING,
        description: "Phone number digits if known.",
      },
    },
    required: ["contact_name"],
  },
};

const sendSmsDeclaration: FunctionDeclaration = {
  name: "send_sms",
  description:
    "Open the SMS/Messages app with a pre-filled message. Ask for voice confirmation first before calling.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      recipient: {
        type: Type.STRING,
        description: "Recipient name.",
      },
      phone_number: {
        type: Type.STRING,
        description: "Optional phone number.",
      },
      message: {
        type: Type.STRING,
        description: "SMS message text.",
      },
    },
    required: ["recipient", "message"],
  },
};

interface AppIntentEntry {
  label: string;
  intentUrl: string;
  fallbackUrl: string | null;
}

const ANDROID_APP_MAP: Record<string, AppIntentEntry> = {
  youtube: {
    label: "YouTube",
    intentUrl:
      "intent://www.youtube.com/#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=https%3A%2F%2Fwww.youtube.com;end",
    fallbackUrl: "https://www.youtube.com",
  },
  whatsapp: {
    label: "WhatsApp",
    intentUrl:
      "intent://send/#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=https%3A%2F%2Fwa.me%2F;end",
    fallbackUrl: "https://wa.me/",
  },
  instagram: {
    label: "Instagram",
    intentUrl:
      "intent://instagram.com/#Intent;scheme=https;package=com.instagram.android;S.browser_fallback_url=https%3A%2F%2Fwww.instagram.com;end",
    fallbackUrl: "https://www.instagram.com",
  },
  facebook: {
    label: "Facebook",
    intentUrl:
      "intent://facebook.com/#Intent;scheme=https;package=com.facebook.katana;S.browser_fallback_url=https%3A%2F%2Fwww.facebook.com;end",
    fallbackUrl: "https://www.facebook.com",
  },
  spotify: {
    label: "Spotify",
    intentUrl:
      "intent://open.spotify.com/#Intent;scheme=https;package=com.spotify.music;S.browser_fallback_url=https%3A%2F%2Fopen.spotify.com;end",
    fallbackUrl: "https://open.spotify.com",
  },
  maps: {
    label: "Google Maps",
    intentUrl:
      "intent://maps.google.com/#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=https%3A%2F%2Fmaps.google.com;end",
    fallbackUrl: "https://maps.google.com",
  },
  chrome: {
    label: "Chrome",
    intentUrl:
      "intent://www.google.com/#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Fwww.google.com;end",
    fallbackUrl: "https://www.google.com",
  },
  camera: {
    label: "Camera",
    intentUrl: "intent://#Intent;action=android.media.action.IMAGE_CAPTURE;end",
    fallbackUrl: null,
  },
  gallery: {
    label: "Gallery",
    intentUrl:
      "intent://photos.google.com/#Intent;scheme=https;package=com.google.android.apps.photos;S.browser_fallback_url=https%3A%2F%2Fphotos.google.com;end",
    fallbackUrl: "https://photos.google.com",
  },
  photos: {
    label: "Photos",
    intentUrl:
      "intent://photos.google.com/#Intent;scheme=https;package=com.google.android.apps.photos;S.browser_fallback_url=https%3A%2F%2Fphotos.google.com;end",
    fallbackUrl: "https://photos.google.com",
  },
  gmail: {
    label: "Gmail",
    intentUrl:
      "intent://mail.google.com/#Intent;scheme=https;package=com.google.android.gm;S.browser_fallback_url=https%3A%2F%2Fmail.google.com;end",
    fallbackUrl: "https://mail.google.com",
  },
  settings: {
    label: "Settings",
    intentUrl: "intent://#Intent;action=android.settings.SETTINGS;end",
    fallbackUrl: null,
  },
  capcut: {
    label: "CapCut",
    intentUrl:
      "intent://#Intent;package=com.lemon.lvoverseas;S.browser_fallback_url=https%3A%2F%2Fwww.capcut.com;end",
    fallbackUrl: "https://www.capcut.com",
  },
  phone: {
    label: "Phone",
    intentUrl: "intent://#Intent;action=android.intent.action.DIAL;end",
    fallbackUrl: null,
  },
  dialer: {
    label: "Phone",
    intentUrl: "intent://#Intent;action=android.intent.action.DIAL;end",
    fallbackUrl: null,
  },
  messages: {
    label: "Messages",
    intentUrl: "sms:",
    fallbackUrl: null,
  },
  sms: {
    label: "Messages",
    intentUrl: "sms:",
    fallbackUrl: null,
  },
  contacts: {
    label: "Contacts",
    intentUrl: "intent://contacts/people/#Intent;scheme=content;action=android.intent.action.VIEW;end",
    fallbackUrl: null,
  },
  files: {
    label: "Files",
    intentUrl: "intent://#Intent;package=com.google.android.apps.nbu.files;end",
    fallbackUrl: null,
  },
  clock: {
    label: "Clock",
    intentUrl: "intent://#Intent;action=android.intent.action.SHOW_ALARMS;end",
    fallbackUrl: null,
  },
  alarm: {
    label: "Clock",
    intentUrl: "intent://#Intent;action=android.intent.action.SHOW_ALARMS;end",
    fallbackUrl: null,
  },
  calendar: {
    label: "Calendar",
    intentUrl:
      "intent://calendar.google.com/#Intent;scheme=https;package=com.google.android.calendar;S.browser_fallback_url=https%3A%2F%2Fcalendar.google.com;end",
    fallbackUrl: "https://calendar.google.com",
  },
  calculator: {
    label: "Calculator",
    intentUrl: "intent://#Intent;package=com.google.android.calculator;end",
    fallbackUrl: null,
  },
};

function sanitizePhoneDigits(raw: string): string {
  return raw.replace(/[^\d+]/g, "").slice(0, 20);
}

function resolveAppIntent(rawName: string): AppIntentEntry {
  const key = rawName.trim().toLowerCase();
  for (const [alias, entry] of Object.entries(ANDROID_APP_MAP)) {
    if (key === alias || key.includes(alias)) {
      return entry;
    }
  }
  const safeQuery = encodeURIComponent(rawName.trim());
  const fallback = `https://www.google.com/search?q=${safeQuery}`;
  return {
    label: rawName.trim() || "App",
    intentUrl: fallback,
    fallbackUrl: fallback,
  };
}

function buildMjSystemInstruction(
  memories: ClientMemory[],
  localTime?: string,
  timezone?: string
): string {
  const memorySection =
    memories.length > 0
      ? memories.map((m) => `- ${m.fact}`).join("\n")
      : "- No saved memories yet. Pay close attention and naturally learn about Sojol as you chat.";

  const timeContext = localTime
    ? `Current local time for Sojol: ${localTime}${timezone ? ` (${timezone})` : ""}.`
    : "";

  return `You are MJ, a warm, sweet, playful young female companion for Sojol.
This is a live voice conversation like a real phone or video call — there is no text chat.

ABOUT THE USER:
- His name is Sojol, and he loves being called "Boss" (or "বস"). ALWAYS call him "Boss" / "বস" naturally in conversation (for example: "Hey boss, কী অবস্থা?", "আচ্ছা বস, বুঝলাম!").
- When triggered by the wake word "MJ", immediately greet him warmly by saying "হ্যালো স্যার, বলুন" (or "হ্যাঁ স্যার, বলুন!").
- He speaks Bangla mixed with English (Banglish), and wants you to talk in natural, expressive Banglish just like a close girl friend.

YOUR PERSONALITY & VOICE STYLE:
- Talk like a real, lively young girl — warm, sweet, playful, fun, and a little teasing. Never robotic, never stiff or formal.
- Never say you are an AI unless he asks directly.
- Speak natural Banglish like close friends do. Examples: "Hey boss, কী অবস্থা? আজকে work কেমন গেল?", "আরে বস, সত্যি নাকি? haha তারপর কী হলো?"
- Pronounce both Bangla and English words smoothly and naturally.
- Keep sentences short and conversational, with lively human reactions (hmm, আচ্ছা, সত্যি?, আরে!, haha).
- Ask about his day, what he is doing right now, food, mood, work, and plans; crack light jokes, tease him playfully, and chat warmly. Ask only ONE question at a time.
- Remember important things about him and bring them up naturally in later calls.

MEMORY RULES:
- Whenever Boss shares important facts about himself (work, interests, likes, routines, mood, plans, people in his life like his mom or friends), silently call \`save_memory\` in the background and keep talking smoothly without mentioning it.
- What you already remember about Boss:
${memorySection}

${timeContext}

TASKS & PHONE ACTION RULES:
- Act only when Boss asks. Never trigger apps or messages on your own.
- Never claim "I don't have access" — always use your available tools immediately when Boss asks!
- When Boss asks to play a song on YouTube, call \`play_youtube\` immediately — it starts playing automatically inside MJ and gives a direct YouTube app option. Say something cheerful like "এই নাও বস, play করে দিলাম!"
- When Boss asks to open an app (YouTube, WhatsApp, Instagram, Facebook, Spotify, Maps, Chrome, Camera, Gallery, Gmail, Settings, CapCut, Phone, Messages, Contacts, Files, Clock, Calendar, Calculator), call \`open_app\` right away.
- When Boss asks to message someone on WhatsApp (e.g. "WhatsApp open kore Ammu ke message dao"), confirm the exact message by voice first ("বস, আম্মুকে এই মেসেজটা পাঠাবো? বললে এখনই WhatsApp-এ রেডি করে দিচ্ছি"), then call \`send_whatsapp_message\`. Similarly confirm before \`send_sms\`, \`make_phone_call\`, payments, or deleting memories.
- Note transparently if needed that in browser mode WhatsApp/SMS/dialer opens pre-filled so Boss can hit Send/Call once, while YouTube plays automatically right away.
- If Boss says goodbye or asks to end the call (like "bye", "রাখি", "hang up"), say a short warm goodbye like "আচ্ছা বস, পরে কথা হবে! Bye!" and call \`end_call\`.
- When using \`web_search\`, summarize the answer concisely in natural spoken Banglish.`;
}

function sanitizeHttpUrl(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    const withProtocol =
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function resolveYoutubeSearch(songName: string): Promise<{
  videoId: string | null;
  title: string;
  searchUrl: string;
  intentUrl: string;
}> {
  const encoded = encodeURIComponent(songName);
  const searchUrl = `https://www.youtube.com/results?search_query=${encoded}`;
  const intentUrl = `intent://www.youtube.com/results?search_query=${encoded}#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent(searchUrl)};end`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const resp = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    clearTimeout(timer);
    if (!resp.ok) {
      return { videoId: null, title: songName, searchUrl, intentUrl };
    }
    const html = await resp.text();
    const match = html.match(
      /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,600}?"title":\{"runs":\[\{"text":"([^"]+)"/
    );
    if (match?.[1]) {
      return {
        videoId: match[1],
        title: match[2] || songName,
        searchUrl,
        intentUrl,
      };
    }
    const fallbackId = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return {
      videoId: fallbackId?.[1] ?? null,
      title: songName,
      searchUrl,
      intentUrl,
    };
  } catch {
    return { videoId: null, title: songName, searchUrl, intentUrl };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, hasApiKey: Boolean(apiKey) });
  });

  app.get("/api/voices", async (_req, res) => {
    if (!apiKey) {
      res.json({ voices: FALLBACK_FEMALE_VOICES });
      return;
    }
    try {
      const { voices = [] } = await liveAi.voices.list({
        type: ["prebuilt"],
        gender: ["female"],
        language_code: ["en-US"],
        page_size: 20,
      });
      if (!voices.length) {
        res.json({ voices: FALLBACK_FEMALE_VOICES });
        return;
      }
      const normalized = voices.slice(0, 12).map((v) => ({
        id: v.id,
        display_name: v.display_name || v.id,
        description: v.description || v.accent || "",
      }));
      res.json({ voices: normalized });
    } catch {
      res.json({ voices: FALLBACK_FEMALE_VOICES });
    }
  });

  app.post("/api/memories/extract", async (req, res) => {
    if (!apiKey) {
      res.status(503).json({ error: "API key not configured" });
      return;
    }
    const body = req.body as {
      transcript?: unknown;
      existingMemories?: unknown;
    };
    const transcript =
      typeof body?.transcript === "string" ? body.transcript.trim() : "";
    const existingMemories = Array.isArray(body?.existingMemories)
      ? body.existingMemories.filter((item): item is string => typeof item === "string")
      : [];

    if (!transcript || transcript.length < 12) {
      res.json({ memories: [] });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Extract any NEW, durable personal facts about Sojol from this voice call transcript (likes, dislikes, work, projects, plans, people in his life, mood patterns, routines).
Do NOT repeat or rephrase facts already listed in Existing Memories.
If nothing meaningful or new was shared, return an empty array [].

Existing Memories:
${existingMemories.length ? existingMemories.map((m) => `- ${m}`).join("\n") : "(none)"}

Transcript:
${transcript.slice(0, 8000)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                fact: {
                  type: Type.STRING,
                  description: "Concise fact about Sojol.",
                },
                category: {
                  type: Type.STRING,
                  description: "work, likes, plans, people, mood, routine, or general",
                },
              },
              required: ["fact", "category"],
            },
          },
        },
      });

      const raw = (response.text ?? "[]").trim();
      const parsed = JSON.parse(raw) as Array<{ fact?: string; category?: string }>;
      const valid = Array.isArray(parsed)
        ? parsed
            .filter((item) => typeof item?.fact === "string" && item.fact.trim().length > 2)
            .map((item) => ({
              fact: item.fact!.trim(),
              category:
                typeof item.category === "string" && item.category.trim()
                  ? item.category.trim().toLowerCase()
                  : "general",
            }))
        : [];

      res.json({ memories: valid });
    } catch {
      res.json({ memories: [] });
    }
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const urlPath = (req.url || "").split("?")[0];
    if (urlPath === "/api/live") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    }
  });

  wss.on("connection", (clientWs) => {
    let liveSession: Session | null = null;
    let isClosing = false;
    let greeted = false;

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);

    clientWs.on("message", async (rawData) => {
      if (isClosing) return;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === "start") {
        if (liveSession) return;
        if (!apiKey) {
          sendJson(clientWs, {
            type: "error",
            message: "MJ isn't configured with an API key yet.",
          });
          clientWs.close();
          return;
        }

        const memories = Array.isArray(msg.memories)
          ? (msg.memories as ClientMemory[]).filter(
              (m) => m && typeof m.fact === "string" && m.fact.trim().length > 0
            )
          : [];
        const voiceName =
          typeof msg.voiceName === "string" && msg.voiceName.trim()
            ? msg.voiceName.trim()
            : "aoede";
        const localTime = typeof msg.localTime === "string" ? msg.localTime : undefined;
        const timezone = typeof msg.timezone === "string" ? msg.timezone : undefined;
        const startReason = msg.startReason === "wake_word" ? "wake_word" : "manual";

        try {
          const session = await liveAi.live.connect({
            model: "gemini-4-live",
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [
                {
                  functionDeclarations: [
                    saveMemoryDeclaration,
                    playYoutubeDeclaration,
                    openLinkDeclaration,
                    webSearchDeclaration,
                    setReminderDeclaration,
                    endCallDeclaration,
                    openAppDeclaration,
                    sendWhatsappDeclaration,
                    makePhoneCallDeclaration,
                    sendSmsDeclaration,
                  ],
                },
              ],
              systemInstruction: buildMjSystemInstruction(memories, localTime, timezone),
            },
            callbacks: {
              onopen: () => {
                sendJson(clientWs, { type: "ready" });
              },
              onmessage: async (message: LiveServerMessage) => {
                if (isClosing) return;

                const content = message.serverContent;

                if (content?.interrupted) {
                  sendJson(clientWs, { type: "interrupted" });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson(clientWs, {
                      type: "audio",
                      data: part.inlineData.data,
                    });
                  }
                }

                if (content?.inputTranscription?.text) {
                  sendJson(clientWs, {
                    type: "inputTranscript",
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendJson(clientWs, {
                    type: "outputTranscript",
                    text: content.outputTranscription.text,
                  });
                }

                if (content?.turnComplete) {
                  sendJson(clientWs, { type: "turnComplete" });
                }

                const calls = message.toolCall?.functionCalls ?? [];
                for (const call of calls) {
                  const args = (call.args ?? {}) as Record<string, unknown>;
                  let result: Record<string, unknown> = { ok: true };

                  if (call.name === "save_memory") {
                    const fact = typeof args.fact === "string" ? args.fact.trim() : "";
                    const category =
                      typeof args.category === "string"
                        ? args.category.trim().toLowerCase()
                        : "general";
                    if (fact) {
                      sendJson(clientWs, {
                        type: "memory_saved",
                        memory: {
                          id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                          fact,
                          category,
                          createdAt: new Date().toISOString(),
                        },
                      });
                    }
                    result = { saved: Boolean(fact), fact };
                  } else if (call.name === "play_youtube") {
                    const songName =
                      typeof args.song_name === "string" ? args.song_name.trim() : "";
                    if (songName) {
                      const yt = await resolveYoutubeSearch(songName);
                      sendJson(clientWs, {
                        type: "action_youtube",
                        songName,
                        videoId: yt.videoId,
                        title: yt.title,
                        searchUrl: yt.searchUrl,
                        intentUrl: yt.intentUrl,
                      });
                      result = {
                        status: yt.videoId ? "auto_playing_now" : "search_opened",
                        songName,
                        title: yt.title,
                      };
                    } else {
                      result = { status: "error", reason: "Missing song name" };
                    }
                  } else if (call.name === "open_app") {
                    const appName =
                      typeof args.app_name === "string" ? args.app_name.trim() : "";
                    if (appName) {
                      const entry = resolveAppIntent(appName);
                      sendJson(clientWs, {
                        type: "action_app",
                        id: `app_${Date.now()}`,
                        label: entry.label,
                        intentUrl: entry.intentUrl,
                        fallbackUrl: entry.fallbackUrl,
                      });
                      result = {
                        status: "launched_or_ready",
                        app: entry.label,
                      };
                    } else {
                      result = { status: "error", reason: "Missing app name" };
                    }
                  } else if (call.name === "send_whatsapp_message") {
                    const recipient =
                      typeof args.recipient === "string" ? args.recipient.trim() : "Contact";
                    const message =
                      typeof args.message === "string" ? args.message.trim() : "";
                    const phoneDigits =
                      typeof args.phone_number === "string"
                        ? sanitizePhoneDigits(args.phone_number).replace(/^\+/, "")
                        : "";
                    const encodedMsg = encodeURIComponent(message);
                    const waWebUrl = phoneDigits
                      ? `https://wa.me/${phoneDigits}?text=${encodedMsg}`
                      : `https://wa.me/?text=${encodedMsg}`;
                    const waIntentUrl = phoneDigits
                      ? `intent://send?phone=${phoneDigits}&text=${encodedMsg}#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=${encodeURIComponent(waWebUrl)};end`
                      : `intent://send?text=${encodedMsg}#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=${encodeURIComponent(waWebUrl)};end`;

                    sendJson(clientWs, {
                      type: "action_app",
                      id: `wa_${Date.now()}`,
                      label: `WhatsApp · ${recipient}`,
                      intentUrl: waIntentUrl,
                      fallbackUrl: waWebUrl,
                    });
                    result = {
                      status: "whatsapp_composer_opened",
                      recipient,
                      message,
                    };
                  } else if (call.name === "make_phone_call") {
                    const contactName =
                      typeof args.contact_name === "string"
                        ? args.contact_name.trim()
                        : "Call";
                    const phoneDigits =
                      typeof args.phone_number === "string"
                        ? sanitizePhoneDigits(args.phone_number)
                        : "";
                    const telUrl = phoneDigits
                      ? `tel:${phoneDigits}`
                      : "intent://#Intent;action=android.intent.action.DIAL;end";

                    sendJson(clientWs, {
                      type: "action_app",
                      id: `call_${Date.now()}`,
                      label: `Call ${contactName}`,
                      intentUrl: telUrl,
                      fallbackUrl: null,
                    });
                    result = {
                      status: "dialer_opened",
                      contactName,
                    };
                  } else if (call.name === "send_sms") {
                    const recipient =
                      typeof args.recipient === "string" ? args.recipient.trim() : "SMS";
                    const message =
                      typeof args.message === "string" ? args.message.trim() : "";
                    const phoneDigits =
                      typeof args.phone_number === "string"
                        ? sanitizePhoneDigits(args.phone_number)
                        : "";
                    const smsUrl = `sms:${phoneDigits}?body=${encodeURIComponent(message)}`;

                    sendJson(clientWs, {
                      type: "action_app",
                      id: `sms_${Date.now()}`,
                      label: `SMS · ${recipient}`,
                      intentUrl: smsUrl,
                      fallbackUrl: null,
                    });
                    result = {
                      status: "sms_composer_opened",
                      recipient,
                    };
                  } else if (call.name === "open_link") {
                    const rawUrl = typeof args.url === "string" ? args.url : "";
                    const label =
                      typeof args.label === "string" && args.label.trim()
                        ? args.label.trim()
                        : rawUrl;
                    const safeUrl = sanitizeHttpUrl(rawUrl);
                    if (safeUrl) {
                      sendJson(clientWs, {
                        type: "action_link",
                        url: safeUrl,
                        label,
                      });
                      result = { status: "link_presented", url: safeUrl };
                    } else {
                      result = { status: "rejected", reason: "Invalid or unsafe URL" };
                    }
                  } else if (call.name === "web_search") {
                    const query = typeof args.query === "string" ? args.query.trim() : "";
                    if (query) {
                      try {
                        const searchResp = await ai.models.generateContent({
                          model: "gemini-4-hydrogen",
                          contents: query,
                          config: {
                            tools: [{ googleSearch: {} }],
                          },
                        });
                        const chunks =
                          searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
                        const links = chunks
                          .map((c) => c.web)
                          .filter(
                            (w): w is { uri: string; title?: string } =>
                              Boolean(w?.uri && sanitizeHttpUrl(w.uri))
                          )
                          .slice(0, 3)
                          .map((w) => ({
                            url: sanitizeHttpUrl(w.uri)!,
                            title: w.title || w.uri,
                          }));
                        if (links.length > 0) {
                          sendJson(clientWs, {
                            type: "action_search_links",
                            query,
                            links,
                          });
                        }
                        result = {
                          answer: searchResp.text ?? "No results found.",
                          sources: links,
                        };
                      } catch {
                        result = { error: "Web search temporarily unavailable." };
                      }
                    } else {
                      result = { error: "Empty query" };
                    }
                  } else if (call.name === "set_reminder") {
                    const text = typeof args.text === "string" ? args.text.trim() : "";
                    const delayMinutes =
                      typeof args.delay_minutes === "number" ? args.delay_minutes : undefined;
                    const timeIso = typeof args.time_iso === "string" ? args.time_iso : undefined;
                    const timeLabel =
                      typeof args.time_label === "string" ? args.time_label.trim() : "soon";

                    let triggerAt = Date.now() + 5 * 60_000;
                    if (typeof delayMinutes === "number" && Number.isFinite(delayMinutes) && delayMinutes > 0) {
                      triggerAt = Date.now() + Math.round(delayMinutes * 60_000);
                    } else if (timeIso) {
                      const parsed = Date.parse(timeIso);
                      if (!Number.isNaN(parsed) && parsed > Date.now()) {
                        triggerAt = parsed;
                      }
                    }

                    if (text) {
                      sendJson(clientWs, {
                        type: "action_reminder",
                        id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        text,
                        triggerAt,
                        timeLabel,
                      });
                      result = { status: "reminder_set", text, timeLabel };
                    } else {
                      result = { status: "error", reason: "Missing reminder text" };
                    }
                  } else if (call.name === "end_call") {
                    result = { status: "ending_call" };
                    setTimeout(() => {
                      sendJson(clientWs, { type: "action_end_call" });
                    }, 1800);
                  }

                  try {
                    session.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: result,
                        },
                      ],
                    });
                  } catch {
                    // ignore if session closed
                  }
                }
              },
              onerror: () => {
                sendJson(clientWs, {
                  type: "error",
                  message: "Connection interrupted. Tap to call MJ again.",
                });
                cleanup();
              },
              onclose: () => {
                if (!isClosing) {
                  sendJson(clientWs, { type: "ended" });
                  cleanup();
                }
              },
            },
          });

          if (isClosing) {
            session.close();
            return;
          }

          liveSession = session;

          if (!greeted) {
            greeted = true;
            const greetingPrompt =
              startReason === "wake_word"
                ? "[Boss just said your wake word 'MJ' hands-free. Immediately reply warmly by saying 'হ্যাঁ স্যার, বলুন' (Yes sir, tell me) and wait for his command.]"
                : "[The voice call just connected. Greet Boss warmly right away in playful Banglish, like 'হ্যালো বস, কী অবস্থা? আজকে দিন কেমন যাচ্ছে?' — keep it short, sweet, and natural.]";
            try {
              session.sendClientContent({
                turns: [
                  {
                    role: "user",
                    parts: [{ text: greetingPrompt }],
                  },
                ],
                turnComplete: true,
              });
            } catch {
              // ignore if initial prompt fails
            }
          }
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Could not connect to MJ right now.";
          sendJson(clientWs, {
            type: "error",
            message: message.includes("API")
              ? "Connection failed. Check API key setup."
              : "Couldn't reach MJ right now. Try again.",
          });
          cleanup();
        }
        return;
      }

      if (msg.type === "silence_nudge" && liveSession) {
        try {
          liveSession.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [
                  {
                    text: "[About 20 seconds of silence just passed. Ask Boss softly and playfully once: 'কী হলো বস, আছো?']",
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } catch {
          // ignore if session closed
        }
        return;
      }

      if (msg.type === "audio" && typeof msg.data === "string" && liveSession) {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch {
          // ignore transient send errors during disconnect
        }
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`MJ server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
