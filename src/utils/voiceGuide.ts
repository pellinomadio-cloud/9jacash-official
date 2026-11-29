/**
 * Voice Guide Utility for Nex-PlayNG Quick Code Purchase.
 *
 * Plays a clear female voice explaining that Nex-PlayNG is legit,
 * advising against using OPay/PalmPay, and instructing users to use
 * Moniepoint, POS, or other commercial banks.
 *
 * Uses live SpeechSynthesis with the best available natural female voice so
 * the spoken instructions always stay in sync with Nex-PlayNG branding.
 */

export const VOICE_GUIDE_TEXT =
  "Hello! Welcome to Nex-PlayNG. Please listen carefully: Nex-PlayNG is 100% legit, verified, and trusted. When paying for your Quick Code, please do NOT use OPay or PalmPay. Instead, make your payment using Moniepoint, a POS machine, or any other commercial bank like Zenith Bank, Access Bank, or GTBank. This ensures your payment is confirmed quickly and your Quick Code is issued immediately. Thank you!";

const VOICE_GUIDE_SPEECH_TEXT =
  "Hello! Welcome to Nex-Play N G. Please listen carefully: Nex-Play N G is 100 percent legit, verified, and trusted. When paying for your Quick Code, please do NOT use OPay or PalmPay. Instead, make your payment using Moniepoint, a POS machine, or any other commercial bank like Zenith Bank, Access Bank, or G T Bank. This ensures your payment is confirmed quickly and your Quick Code is issued immediately. Thank you!";

export interface VoiceGuideState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  hasPlayedOnce: boolean;
}

type StateListener = (state: VoiceGuideState) => void;

class VoiceGuideManager {
  private isPlaying = false;
  private currentTime = 0;
  private duration = 26;
  private hasPlayedOnce = false;
  private listeners: Set<StateListener> = new Set();
  private speechUtterance: SpeechSynthesisUtterance | null = null;
  private voicesTimer: ReturnType<typeof setTimeout> | null = null;
  private gestureCleanup: (() => void) | null = null;
  private playSessionId = 0;

  private notify() {
    const state: VoiceGuideState = {
      isPlaying: this.isPlaying,
      currentTime: this.currentTime,
      duration: this.duration,
      hasPlayedOnce: this.hasPlayedOnce,
    };
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error(err);
      }
    });
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener({
      isPlaying: this.isPlaying,
      currentTime: this.currentTime,
      duration: this.duration,
      hasPlayedOnce: this.hasPlayedOnce,
    });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): VoiceGuideState {
    return {
      isPlaying: this.isPlaying,
      currentTime: this.currentTime,
      duration: this.duration,
      hasPlayedOnce: this.hasPlayedOnce,
    };
  }

  private clearPendingTimers() {
    if (this.voicesTimer) {
      clearTimeout(this.voicesTimer);
      this.voicesTimer = null;
    }
    if (this.gestureCleanup) {
      try {
        this.gestureCleanup();
      } catch {
        // Ignore
      }
      this.gestureCleanup = null;
    }
  }

  public async play(): Promise<void> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.isPlaying = false;
      this.notify();
      return;
    }

    this.stop();
    const sessionId = ++this.playSessionId;
    let hasStarted = false;

    const executeSpeak = () => {
      if (sessionId !== this.playSessionId) return;
      try {
        window.speechSynthesis.cancel();

        const utterance = new SpeechSynthesisUtterance(VOICE_GUIDE_SPEECH_TEXT);
        utterance.rate = 0.94;
        utterance.pitch = 1.08;
        utterance.volume = 1.0;

        const voice = getPreferredFemaleVoice();
        if (voice) {
          utterance.voice = voice;
        }

        utterance.onstart = () => {
          if (sessionId !== this.playSessionId) return;
          hasStarted = true;
          this.isPlaying = true;
          this.hasPlayedOnce = true;
          this.notify();
        };

        utterance.onend = () => {
          if (sessionId !== this.playSessionId) return;
          this.isPlaying = false;
          this.currentTime = 0;
          this.speechUtterance = null;
          this.clearPendingTimers();
          this.notify();
        };

        utterance.onerror = () => {
          if (sessionId !== this.playSessionId) return;
          this.isPlaying = false;
          this.speechUtterance = null;
          this.notify();
        };

        this.speechUtterance = utterance;
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.warn('VoiceGuide: Speech synthesis error', e);
        if (sessionId === this.playSessionId) {
          this.isPlaying = false;
          this.notify();
        }
      }
    };

    try {
      const voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        executeSpeak();
      } else {
        const handleVoicesChanged = () => {
          window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
          if (this.voicesTimer) {
            clearTimeout(this.voicesTimer);
            this.voicesTimer = null;
          }
          executeSpeak();
        };
        window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
        this.voicesTimer = setTimeout(() => {
          window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
          this.voicesTimer = null;
          executeSpeak();
        }, 350);
      }

      // If browser defers auto-speech until gesture, start cleanly on first tap
      const handleGestureUnlock = () => {
        if (this.gestureCleanup) {
          this.gestureCleanup();
          this.gestureCleanup = null;
        }
        if (sessionId === this.playSessionId && !hasStarted && !window.speechSynthesis.speaking) {
          executeSpeak();
        }
      };

      const removeListeners = () => {
        window.removeEventListener('pointerdown', handleGestureUnlock);
        window.removeEventListener('touchstart', handleGestureUnlock);
        window.removeEventListener('click', handleGestureUnlock);
      };

      window.addEventListener('pointerdown', handleGestureUnlock, { passive: true, once: true });
      window.addEventListener('touchstart', handleGestureUnlock, { passive: true, once: true });
      window.addEventListener('click', handleGestureUnlock, { passive: true, once: true });
      this.gestureCleanup = removeListeners;
    } catch (e) {
      console.warn('VoiceGuide: playback error', e);
      this.isPlaying = false;
      this.notify();
    }
  }

  public pause(): void {
    // Cancel speech cleanly so mobile Safari/Chrome don't get stuck in a broken paused state
    this.stop();
  }

  public replay(): void {
    this.play();
  }

  public toggle(): void {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public stop(): void {
    this.playSessionId++;
    this.clearPendingTimers();
    this.speechUtterance = null;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    this.isPlaying = false;
    this.currentTime = 0;
    this.notify();
  }
}

export const voiceGuide = new VoiceGuideManager();

// --------------------------------------------------------------------
// DEDICATED FEMALE VOICE ADVISOR FOR NEW USERS, KYC & TAX CLEARANCE
// --------------------------------------------------------------------

export const NEW_USER_QUICKCODE_SPEECH_TEXT =
  "Congratulations and welcome to Nex-Play N G! Your account is ready for instant withdrawal! Please click the Buy Quick Code button on your dashboard and buy a Quick Code so you can withdraw your money immediately. All you need in making a withdrawal is a Quick Code! You can also click the Earn button anytime to earn even more money on the platform. Happy earning!";

export const BUY_QUICKCODE_REMINDER_SPEECH_TEXT =
  "Buy your Quick Code and withdraw!";

export const KYC_PENDING_SPEECH_TEXT =
  "Hello! You have a pending withdrawal waiting for payout. Please complete your KYC verification so your withdrawal can be credited directly to your bank account. Without completing your KYC verification, your first withdrawal cannot be delivered. Please complete your KYC now.";

export const TAX_CLEARANCE_SPEECH_TEXT =
  "Congratulations on completing your KYC verification! You are now 99% done with your first withdrawal. Please complete your statutory 11.9% tax clearance so your funds can be disbursed directly to your bank account.";

let pendingSpeechCleanup: (() => void) | null = null;
let repeatQuickCodeReminderTimer: ReturnType<typeof setTimeout> | null = null;
const firstQuickCodeVoicePlayedMemory = new Set<string>();

function hasFirstQuickCodeVoicePlayed(userId: string): boolean {
  const key = userId || 'guest';
  if (firstQuickCodeVoicePlayedMemory.has(key)) return true;
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem(`9jacash_first_qc_voice_done_${key}`) === 'true';
    } catch {}
  }
  return false;
}

function markFirstQuickCodeVoicePlayed(userId: string): void {
  const key = userId || 'guest';
  firstQuickCodeVoicePlayedMemory.add(key);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`9jacash_first_qc_voice_done_${key}`, 'true');
    } catch {}
  }
}

/**
 * Finds the most natural, warm, and beautiful female English voice available on the device
 */
function getPreferredFemaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const enVoices = voices.filter((v) => (v.lang || '').toLowerCase().startsWith('en'));
  const pool = enVoices.length > 0 ? enVoices : voices;

  // Score voices to pick the most natural, pleasant female voice
  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = -1;

  for (const v of pool) {
    const name = (v.name || '').toLowerCase();
    const lang = (v.lang || '').toLowerCase();
    let score = 0;

    // Explicitly avoid known male voice names
    if (
      (name.includes('male') && !name.includes('female')) ||
      name.includes('david') ||
      name.includes('mark') ||
      name.includes('daniel') ||
      name.includes('george') ||
      name.includes('james') ||
      name.includes('alex') ||
      name.includes('fred') ||
      name.includes('guy') ||
      name.includes('christopher') ||
      name.includes('eric') ||
      name.includes('ryan')
    ) {
      continue;
    }

    // Premium / Neural / Natural female voices (highest priority)
    if (
      name.includes('aria') ||
      name.includes('jenny') ||
      name.includes('sonia') ||
      name.includes('libby') ||
      name.includes('natasha') ||
      name.includes('clara')
    ) {
      score += 100;
    }
    if (name.includes('google uk english female') || name.includes('google us english')) {
      score += 95;
    }
    if (
      name.includes('natural') ||
      name.includes('neural') ||
      name.includes('premium') ||
      name.includes('enhanced')
    ) {
      score += 50;
    }
    if (
      name.includes('samantha') ||
      name.includes('victoria') ||
      name.includes('karen') ||
      name.includes('serena') ||
      name.includes('ava') ||
      name.includes('allison') ||
      name.includes('moira') ||
      name.includes('tessa') ||
      name.includes('susan') ||
      name.includes('zira') ||
      name.includes('hazel') ||
      name.includes('nicky')
    ) {
      score += 80;
    }
    if (name.includes('female') || name.includes('woman') || name.includes('kore')) {
      score += 75;
    }
    if (
      lang.includes('en-gb') ||
      lang.includes('en-us') ||
      lang.includes('en-ng') ||
      lang.includes('en-au')
    ) {
      score += 15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }

  return bestVoice || pool[0] || null;
}

function speakWithFemaleVoice(
  text: string,
  options: { rate?: number; pitch?: number; onStart?: () => void; onEnd?: () => void } = {}
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;

  try {
    if (pendingSpeechCleanup) {
      try {
        pendingSpeechCleanup();
      } catch {}
      pendingSpeechCleanup = null;
    }
    window.speechSynthesis.cancel();

    let isCancelled = false;
    let hasStarted = false;

    const executeSpeak = () => {
      if (isCancelled) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = options.rate ?? 0.95;
        utterance.pitch = options.pitch ?? 1.1;
        utterance.volume = 1.0;

        const voice = getPreferredFemaleVoice();
        if (voice) {
          utterance.voice = voice;
        }

        utterance.onstart = () => {
          hasStarted = true;
          if (options.onStart) options.onStart();
        };

        utterance.onend = () => {
          if (!isCancelled && options.onEnd) options.onEnd();
        };

        utterance.onerror = () => {
          if (!isCancelled && options.onEnd) options.onEnd();
        };

        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.warn('Voice synthesis playback error:', e);
      }
    };

    const voices = window.speechSynthesis.getVoices();
    let voicesTimer: ReturnType<typeof setTimeout> | null = null;

    if (voices && voices.length > 0) {
      executeSpeak();
    } else {
      const handleVoicesChanged = () => {
        window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
        if (voicesTimer) clearTimeout(voicesTimer);
        executeSpeak();
      };
      window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
      voicesTimer = setTimeout(() => {
        window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
        executeSpeak();
      }, 350);
    }

    // Fallback unlock listener in case mobile browser deferred speech until user gesture
    const handleGestureUnlock = () => {
      removeGestureListeners();
      if (!isCancelled && !hasStarted && !window.speechSynthesis.speaking) {
        executeSpeak();
      }
    };

    const removeGestureListeners = () => {
      window.removeEventListener('pointerdown', handleGestureUnlock);
      window.removeEventListener('touchstart', handleGestureUnlock);
      window.removeEventListener('click', handleGestureUnlock);
    };

    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true, once: true });
    window.addEventListener('touchstart', handleGestureUnlock, { passive: true, once: true });
    window.addEventListener('click', handleGestureUnlock, { passive: true, once: true });

    pendingSpeechCleanup = () => {
      isCancelled = true;
      if (voicesTimer) clearTimeout(voicesTimer);
      removeGestureListeners();
    };

    return true;
  } catch (err) {
    console.warn('Female voice advisor error:', err);
    return false;
  }
}

/**
 * First plays the full cheering welcome message explaining how to buy a Quick Code and earn.
 * After the first voice message has played, every subsequent message says:
 * "Buy your Quick Code and withdraw!" until the user purchases their Quick Code.
 */
export function speakNewUserQuickCodeAdvice(
  userId = 'guest',
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  stopAllVoiceAdvice();

  let sessionActive = true;

  const scheduleNextShortReminder = () => {
    if (!sessionActive) return;
    if (repeatQuickCodeReminderTimer) clearTimeout(repeatQuickCodeReminderTimer);
    repeatQuickCodeReminderTimer = setTimeout(() => {
      if (!sessionActive) return;
      speakWithFemaleVoice(BUY_QUICKCODE_REMINDER_SPEECH_TEXT, {
        rate: 0.95,
        pitch: 1.12,
        onStart,
        onEnd: () => {
          if (onEnd) onEnd();
          scheduleNextShortReminder();
        },
      });
    }, 8500);
  };

  const alreadyPlayedFirst = hasFirstQuickCodeVoicePlayed(userId);
  const textToSpeak = alreadyPlayedFirst
    ? BUY_QUICKCODE_REMINDER_SPEECH_TEXT
    : NEW_USER_QUICKCODE_SPEECH_TEXT;

  const result = speakWithFemaleVoice(textToSpeak, {
    rate: 0.96,
    pitch: 1.12,
    onStart: () => {
      markFirstQuickCodeVoicePlayed(userId);
      if (onStart) onStart();
    },
    onEnd: () => {
      markFirstQuickCodeVoicePlayed(userId);
      if (onEnd) onEnd();
      scheduleNextShortReminder();
    },
  });

  const prevCleanup = pendingSpeechCleanup;
  pendingSpeechCleanup = () => {
    sessionActive = false;
    if (repeatQuickCodeReminderTimer) {
      clearTimeout(repeatQuickCodeReminderTimer);
      repeatQuickCodeReminderTimer = null;
    }
    if (prevCleanup) prevCleanup();
  };

  return result;
}

/**
 * Plays a clear female voice advising the user to complete KYC for their pending withdrawal
 */
export function speakKycPendingAdvice(onStart?: () => void, onEnd?: () => void): boolean {
  stopAllVoiceAdvice();
  return speakWithFemaleVoice(KYC_PENDING_SPEECH_TEXT, {
    rate: 0.94,
    pitch: 1.08,
    onStart,
    onEnd,
  });
}

/**
 * Plays a clear female voice advising the user to complete statutory tax clearance (99% stage)
 */
export function speakTaxClearanceAdvice(onStart?: () => void, onEnd?: () => void): boolean {
  stopAllVoiceAdvice();
  return speakWithFemaleVoice(TAX_CLEARANCE_SPEECH_TEXT, {
    rate: 0.94,
    pitch: 1.08,
    onStart,
    onEnd,
  });
}

/**
 * Stops any active speech synthesis advice immediately
 */
export function stopAllVoiceAdvice(): void {
  if (repeatQuickCodeReminderTimer) {
    clearTimeout(repeatQuickCodeReminderTimer);
    repeatQuickCodeReminderTimer = null;
  }
  if (pendingSpeechCleanup) {
    try {
      pendingSpeechCleanup();
    } catch {}
    pendingSpeechCleanup = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}


