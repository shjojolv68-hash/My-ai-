import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ExternalLink, X } from "lucide-react";
import type { AppLaunchAction, LinkAction, YoutubeAction } from "../types.ts";

interface ActionOverlayProps {
  youtubeAction: YoutubeAction | null;
  onDismissYoutube: () => void;
  appAction: AppLaunchAction | null;
  onDismissApp: () => void;
  linkAction: LinkAction | null;
  onDismissLink: () => void;
  dueReminderText: string | null;
  onDismissReminder: () => void;
}

export function ActionOverlay({
  youtubeAction,
  onDismissYoutube,
  appAction,
  onDismissApp,
  linkAction,
  onDismissLink,
  dueReminderText,
  onDismissReminder,
}: ActionOverlayProps) {
  const [desktopNote, setDesktopNote] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(100);
  const autoLaunchRef = useRef<HTMLAnchorElement | null>(null);

  const isAndroid =
    typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

  useEffect(() => {
    setDesktopNote(null);
    if (!appAction) return;

    // Attempt automatic launch immediately; keep fallback button for 10s if Chrome blocks un-gestured intent
    const launchTimer = setTimeout(() => {
      if (isAndroid || appAction.fallbackUrl) {
        try {
          autoLaunchRef.current?.click();
        } catch {
          // fallback button remains visible
        }
      }
    }, 80);

    const total = 10_000;
    const tick = () => {
      const remaining = Math.max(0, appAction.expiresAt - Date.now());
      setProgressPct((remaining / total) * 100);
      if (remaining <= 0) {
        onDismissApp();
      }
    };

    tick();
    const timer = setInterval(tick, 100);
    return () => {
      clearTimeout(launchTimer);
      clearInterval(timer);
    };
  }, [appAction, isAndroid, onDismissApp]);

  if (!youtubeAction && !appAction && !linkAction && !dueReminderText) {
    return null;
  }

  const targetHref = appAction
    ? isAndroid
      ? appAction.intentUrl
      : appAction.fallbackUrl || "#"
    : "#";

  const isDeviceOnlyOnNonAndroid =
    Boolean(appAction) && !isAndroid && !appAction?.fallbackUrl;

  return (
    <>
      {(dueReminderText || linkAction || youtubeAction) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-0 top-16 z-30 flex flex-col items-center gap-3 px-5 pointer-events-none"
        >
          {dueReminderText && (
            <div className="pointer-events-auto w-full max-w-sm bg-neutral-950/95 backdrop-blur-xl border border-white/10 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-light text-white/45">Reminder</div>
                <div className="text-sm font-light text-white/95 truncate">
                  {dueReminderText}
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissReminder}
                aria-label="Dismiss reminder"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/45 hover:text-white transition-colors shrink-0"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>
          )}

          {linkAction && (
            <div className="pointer-events-auto w-full max-w-sm bg-neutral-950/95 backdrop-blur-xl border border-white/10 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
              <a
                href={linkAction.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 flex items-center gap-2.5 min-h-[44px] text-sm font-light text-white/90 hover:text-white transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-white/50 stroke-[1.5] shrink-0" />
                <span className="truncate">{linkAction.label}</span>
              </a>
              <button
                type="button"
                onClick={onDismissLink}
                aria-label="Close link"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/45 hover:text-white transition-colors shrink-0"
              >
                <X className="w-4 h-4 stroke-[1.5]" />
              </button>
            </div>
          )}

          {youtubeAction && (
            <div className="pointer-events-auto w-full max-w-sm bg-neutral-950/95 backdrop-blur-xl border border-white/10 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2">
                <span className="text-xs font-light text-white/80 truncate">
                  {youtubeAction.title}
                </span>
                <div className="flex items-center shrink-0">
                  <a
                    href={isAndroid ? youtubeAction.intentUrl : youtubeAction.searchUrl}
                    target={isAndroid ? undefined : "_blank"}
                    rel={isAndroid ? undefined : "noopener noreferrer"}
                    aria-label="Open in YouTube app"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white/45 hover:text-white transition-colors"
                  >
                    <ExternalLink className="w-4 h-4 stroke-[1.5]" />
                  </a>
                  <button
                    type="button"
                    onClick={onDismissYoutube}
                    aria-label="Close YouTube player"
                    className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-white/45 hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4 stroke-[1.5]" />
                  </button>
                </div>
              </div>

              {youtubeAction.videoId ? (
                <div className="w-full aspect-video bg-black">
                  <iframe
                    src={`https://www.youtube.com/embed/${youtubeAction.videoId}?autoplay=1&playsinline=1`}
                    title={youtubeAction.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                </div>
              ) : (
                <div className="px-4 pb-4 pt-1">
                  <a
                    href={isAndroid ? youtubeAction.intentUrl : youtubeAction.searchUrl}
                    target={isAndroid ? undefined : "_blank"}
                    rel={isAndroid ? undefined : "noopener noreferrer"}
                    className="inline-flex items-center gap-2 text-sm font-light text-white/90 underline underline-offset-4 hover:text-white"
                  >
                    <span>Open "{youtubeAction.songName}" in YouTube</span>
                    <ExternalLink className="w-4 h-4 stroke-[1.5]" />
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {appAction && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-0 bottom-28 z-30 flex flex-col items-center px-6 pointer-events-none"
        >
          <div className="pointer-events-auto relative w-full max-w-xs overflow-hidden rounded-full bg-white/[0.12] backdrop-blur-xl border border-white/20 flex items-center">
            <a
              ref={autoLaunchRef}
              href={targetHref}
              target={isAndroid || isDeviceOnlyOnNonAndroid ? undefined : "_blank"}
              rel={isAndroid || isDeviceOnlyOnNonAndroid ? undefined : "noopener noreferrer"}
              onClick={(e) => {
                if (isDeviceOnlyOnNonAndroid) {
                  e.preventDefault();
                  setDesktopNote(
                    `${appAction.label} opens directly on your Android phone.`
                  );
                  return;
                }
                setTimeout(() => onDismissApp(), 300);
              }}
              className="flex-1 min-h-[54px] pl-6 pr-3 flex items-center justify-center gap-2.5 text-base font-normal tracking-wide text-white hover:bg-white/[0.06] active:scale-[0.98] transition-all"
            >
              <span className="truncate">Open {appAction.label}</span>
              <ArrowUpRight className="w-4 h-4 stroke-[1.7] shrink-0 text-white/80" />
            </a>

            <button
              type="button"
              onClick={onDismissApp}
              aria-label="Dismiss open button"
              className="min-w-[48px] min-h-[54px] pr-2 flex items-center justify-center text-white/45 hover:text-white transition-colors shrink-0"
            >
              <X className="w-4 h-4 stroke-[1.5]" />
            </button>

            <div
              aria-hidden="true"
              className="absolute bottom-0 left-0 h-[2px] bg-white/55 transition-[width] duration-100 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {isAndroid && appAction.fallbackUrl && (
            <a
              href={appAction.fallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setTimeout(() => onDismissApp(), 300)}
              className="pointer-events-auto mt-2 text-xs font-light text-white/50 hover:text-white/90 transition-colors py-1"
            >
              Open in browser instead
            </a>
          )}

          {desktopNote && (
            <p className="mt-2.5 text-xs font-light text-white/60 text-center">
              {desktopNote}
            </p>
          )}
        </div>
      )}
    </>
  );
}
