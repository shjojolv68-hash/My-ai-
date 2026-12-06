import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function containsWakeWord(rawTranscript: string): boolean {
  const text = rawTranscript.trim().toLowerCase();
  if (!text) return false;

  const banglaMatches = ["এমজে", "এম জে", "হে এমজে", "হেই এমজে", "হ্যালো এমজে"];
  if (banglaMatches.some((phrase) => text.includes(phrase))) {
    return true;
  }

  // English / Banglish wake word variations
  return /\b(hey\s*m\.?\s*j\.?|hi\s*m\.?\s*j\.?|hello\s*m\.?\s*j\.?|m\.?\s*j\.?|emjay|em\s+jay)\b/i.test(
    text
  );
}

interface UseWakeWordOptions {
  enabled: boolean;
  paused: boolean;
  onWakeWord: () => void;
}

export function useWakeWord({ enabled, paused, onWakeWord }: UseWakeWordOptions) {
  const [supported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [needsActivation, setNeedsActivation] = useState(false);

  const onWakeWordRef = useRef(onWakeWord);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const langRef = useRef<"bn-BD" | "en-US">("bn-BD");
  const lastWakeAtRef = useRef(0);
  const activeStateRef = useRef({ enabled, paused });

  useEffect(() => {
    onWakeWordRef.current = onWakeWord;
  }, [onWakeWord]);

  useEffect(() => {
    activeStateRef.current = { enabled, paused };
  }, [enabled, paused]);

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        try {
          rec.abort();
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (!activeStateRef.current.enabled || activeStateRef.current.paused) return;
    if (recognitionRef.current) return;

    const rec = new Ctor();
    rec.lang = langRef.current;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        for (let alt = 0; alt < result.length; alt++) {
          const transcript = result[alt]?.transcript || "";
          if (containsWakeWord(transcript)) {
            const now = Date.now();
            if (now - lastWakeAtRef.current > 3000) {
              lastWakeAtRef.current = now;
              stopRecognition();
              onWakeWordRef.current();
              return;
            }
          }
        }
      }
    };

    rec.onerror = (event) => {
      const err = event.error;
      if (err === "language-not-supported" && langRef.current === "bn-BD") {
        langRef.current = "en-US";
      } else if (err === "not-allowed" || err === "service-not-allowed") {
        setNeedsActivation(true);
        stopRecognition();
      }
    };

    rec.onend = () => {
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      if (
        activeStateRef.current.enabled &&
        !activeStateRef.current.paused &&
        !restartTimerRef.current
      ) {
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null;
          startRecognition();
        }, 450);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setNeedsActivation(false);
    } catch {
      recognitionRef.current = null;
      setNeedsActivation(true);
    }
  }, [stopRecognition]);

  useEffect(() => {
    if (!supported) return;
    if (enabled && !paused) {
      const timer = setTimeout(() => {
        startRecognition();
      }, 350);
      return () => {
        clearTimeout(timer);
        stopRecognition();
      };
    }
    stopRecognition();
    return undefined;
  }, [supported, enabled, paused, startRecognition, stopRecognition]);

  const activateFromGesture = useCallback(() => {
    setNeedsActivation(false);
    if (enabled && !paused) {
      stopRecognition();
      startRecognition();
    }
  }, [enabled, paused, startRecognition, stopRecognition]);

  return {
    supported,
    needsActivation,
    activateFromGesture,
    stopNow: stopRecognition,
  };
}
