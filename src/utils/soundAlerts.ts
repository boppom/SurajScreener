let sharedAudioCtx: AudioContext | null = null;
let listenersBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Browser may block until a direct click/keydown gesture occurs
      });
    }
  } catch {
    // Ignore blocked WebAudio in restricted frames
  }
}

export function bindAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || listenersBound) {
    return () => {};
  }
  listenersBound = true;
  const handleGesture = () => {
    unlockAudioContext();
  };
  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', handleGesture);
    window.removeEventListener('keydown', handleGesture);
    listenersBound = false;
  };
}

function scheduleTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'triangle'
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqHz, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

function runWithRunningContext(callback: (ctx: AudioContext) => void): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'running') {
    callback(ctx);
    return true;
  }
  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          callback(ctx);
        }
      })
      .catch(() => {});
  }
  return false;
}

/**
 * Distinct, audible ascending 3-note chime played when the scanner completes and finds matches.
 */
export function playScanMatchChime(): boolean {
  return runWithRunningContext((ctx) => {
    // C5 -> E5 -> G5 -> C6 clear alert sequence
    scheduleTone(ctx, 523.25, 0.0, 0.16, 0.14, 'triangle');
    scheduleTone(ctx, 659.25, 0.12, 0.16, 0.16, 'triangle');
    scheduleTone(ctx, 783.99, 0.24, 0.18, 0.16, 'sine');
    scheduleTone(ctx, 1046.5, 0.36, 0.34, 0.18, 'sine');
  });
}

/**
 * High-clarity double-pulse Entry Alert chime played when Option price touches Option VWAP.
 */
export function playOptionVwapTouchChime(): boolean {
  return runWithRunningContext((ctx) => {
    // Pulse 1: A5 -> C#6 -> E6
    scheduleTone(ctx, 880.0, 0.0, 0.16, 0.18, 'triangle');
    scheduleTone(ctx, 1108.73, 0.11, 0.16, 0.18, 'sine');
    scheduleTone(ctx, 1318.51, 0.22, 0.24, 0.2, 'sine');
    // Pulse 2: Confirmation ping so trader recognizes entry alert immediately
    scheduleTone(ctx, 1046.5, 0.52, 0.16, 0.16, 'triangle');
    scheduleTone(ctx, 1567.98, 0.65, 0.34, 0.2, 'sine');
  });
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export async function requestDesktopNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (window.Notification.permission === 'default') {
      try {
        return await window.Notification.requestPermission();
      } catch {
        return window.Notification.permission;
      }
    }
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export function sendDesktopAlertNotification(
  title: string,
  body: string,
  tag: string
): boolean {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return false;
    }
    if (window.Notification.permission !== 'granted') {
      return false;
    }
    new window.Notification(title, {
      body,
      tag,
      requireInteraction: false,
    });
    return true;
  } catch {
    return false;
  }
}

const SEEN_ALERTS_STORAGE_KEY = 'nse_scanner_seen_alerts_v1';
const memorySeenAlerts = new Set<string>();

export function getIstNowParts(): {
  dateStr: string;
  dayOfWeek: number;
  minutesOfDay: number;
  hhmm: string;
} {
  const now = new Date();
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000);
  const yyyy = ist.getFullYear();
  const mm = String(ist.getMonth() + 1).padStart(2, '0');
  const dd = String(ist.getDate()).padStart(2, '0');
  const hh = ist.getHours();
  const min = ist.getMinutes();
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    dayOfWeek: ist.getDay(),
    minutesOfDay: hh * 60 + min,
    hhmm: `${String(hh).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
  };
}

/**
 * True only during weekday NSE equity/F&O trading hours (Mon-Fri, 09:15 to 15:30 IST).
 */
export function isIstWeekdayMarketHours(): boolean {
  const ist = getIstNowParts();
  const isWeekday = ist.dayOfWeek >= 1 && ist.dayOfWeek <= 5;
  return isWeekday && ist.minutesOfDay >= 9 * 60 + 15 && ist.minutesOfDay <= 15 * 60 + 30;
}

/**
 * Authoritative live check combining NSE IST hours + backend holiday/session status.
 */
export function isLiveNseSession(marketStatus?: 'LIVE' | 'CLOSED' | string | null): boolean {
  if (marketStatus === 'CLOSED') return false;
  return isIstWeekdayMarketHours();
}

/**
 * Bearish Futures alerts only fire when market is LIVE and cross occurred within `maxAgeMinutes` (default 60 min).
 * Any cross from earlier in the morning (> 1 hour ago), weekend/holiday, or closed session is suppressed.
 */
export function isBearishCrossCurrent(
  crossTime: string | null | undefined,
  sessionDate?: string | null,
  marketStatus?: 'LIVE' | 'CLOSED' | string,
  maxAgeMinutes = 60
): boolean {
  if (!isLiveNseSession(marketStatus)) return false;
  if (!crossTime) return false;
  const match = String(crossTime).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return false;
  const crossH = Number(match[1]);
  const crossM = Number(match[2]);
  if (!Number.isFinite(crossH) || !Number.isFinite(crossM)) return false;

  const ist = getIstNowParts();
  if (sessionDate && sessionDate.slice(0, 10) !== ist.dateStr) {
    return false;
  }
  const crossMinutes = crossH * 60 + crossM;
  const ageMinutes = ist.minutesOfDay - crossMinutes;
  return ageMinutes >= -2 && ageMinutes <= maxAgeMinutes;
}

function getTodayDateKey(): string {
  return getIstNowParts().dateStr;
}

function loadSeenAlertsSet(): Set<string> {
  if (typeof window === 'undefined') return memorySeenAlerts;
  try {
    const raw = window.localStorage.getItem(SEEN_ALERTS_STORAGE_KEY);
    if (!raw) return memorySeenAlerts;
    const parsed = JSON.parse(raw) as { date?: string; keys?: string[] };
    if (parsed?.date !== getTodayDateKey() || !Array.isArray(parsed.keys)) {
      window.localStorage.removeItem(SEEN_ALERTS_STORAGE_KEY);
      return memorySeenAlerts;
    }
    for (const k of parsed.keys) {
      memorySeenAlerts.add(k);
    }
  } catch {
    // Ignore storage errors in restricted iframes
  }
  return memorySeenAlerts;
}

export function hasAlertBeenReceived(alertKey: string): boolean {
  return loadSeenAlertsSet().has(alertKey);
}

export function markAlertsReceived(alertKeys: string[]): void {
  if (!alertKeys.length) return;
  const seen = loadSeenAlertsSet();
  for (const key of alertKeys) {
    seen.add(key);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        SEEN_ALERTS_STORAGE_KEY,
        JSON.stringify({
          date: getTodayDateKey(),
          keys: Array.from(seen).slice(-500),
        })
      );
    } catch {
      // Ignore storage errors in restricted iframes
    }
  }
}

