import { type Currency, CRORE, LAKH } from '@leagueforge/shared';

const trim = (value: number) => String(Number(value.toFixed(2)));

const currencyWords: Record<Exclude<Currency, 'INR'>, string> = {
  USD: 'dollars',
  EUR: 'euros',
  GBP: 'pounds',
  AUD: 'Australian dollars',
};

// Money as an auctioneer would say it: "2.2 crore", "75 lakh", "12.5 million dollars"
export function spokenMoney(amount: number, currency: Currency): string {
  if (currency === 'INR') {
    return amount >= CRORE ? `${trim(amount / CRORE)} crore` : `${trim(amount / LAKH)} lakh`;
  }
  const unit = currencyWords[currency];
  if (amount >= 1e9) return `${trim(amount / 1e9)} billion ${unit}`;
  if (amount >= 1e6) return `${trim(amount / 1e6)} million ${unit}`;
  if (amount >= 1e3) return `${trim(amount / 1e3)} thousand ${unit}`;
  return `${amount} ${unit}`;
}

// The room's voice: it calls each lot, every new price and the hammer, using the browser's own
// speech, so nothing is downloaded. A new price cuts off the last one rather than queueing behind
// it, so in a fast bidding war the voice always says the price that stands now.
export class Announcer {
  private enabled = false;
  private voice: SpeechSynthesisVoice | null = null;
  private line: SpeechSynthesisUtterance | null = null;
  private ticket = 0;

  static supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  enable(): void {
    if (!Announcer.supported()) return;
    this.enabled = true;
    this.pickVoice();
    window.speechSynthesis.onvoiceschanged = () => this.pickVoice();
  }

  disable(): void {
    this.enabled = false;
    if (Announcer.supported()) window.speechSynthesis.cancel();
  }

  get on(): boolean {
    return this.enabled;
  }

  // interrupt: drop anything still being said, for news that replaces it
  say(text: string, { interrupt = false }: { interrupt?: boolean } = {}): void {
    if (!this.enabled || !Announcer.supported()) return;
    const synth = window.speechSynthesis;
    const ticket = ++this.ticket;
    if (interrupt && (synth.speaking || synth.pending)) {
      synth.cancel();
      // Chrome drops an utterance queued in the same tick as cancel(), so the new line waits a
      // moment; a newer price arriving in that moment replaces it instead of queueing behind it
      window.setTimeout(() => {
        if (ticket === this.ticket) this.speak(text);
      }, 80);
      return;
    }
    this.speak(text);
  }

  private speak(text: string): void {
    const synth = window.speechSynthesis;
    const line = new SpeechSynthesisUtterance(text);
    if (this.voice) {
      line.voice = this.voice;
      line.lang = this.voice.lang;
    } else {
      line.lang = 'en-IN';
    }
    // Normal speed and full volume: a touch slower than before, so prices are heard clearly
    line.rate = 1;
    line.pitch = 1;
    line.volume = 1;
    // Held on to, as Chrome stops speaking a line that has been garbage collected
    this.line = line;
    line.onend = () => {
      if (this.line === line) this.line = null;
    };
    // Safari and Chrome can leave the queue paused after a cancel
    synth.resume();
    synth.speak(line);
  }

  // The clearest English voice on the device: the high-quality ones first (Google's in Chrome,
  // the Premium and Enhanced ones on Apple devices, Microsoft's Natural ones), then Indian,
  // British and American English. macOS novelty voices are never picked.
  private pickVoice(): void {
    const voices = window.speechSynthesis
      .getVoices()
      .filter((voice) => voice.lang.toLowerCase().startsWith('en') && !NOVELTY.test(voice.name));
    const score = (voice: SpeechSynthesisVoice) =>
      (CLEAR.test(voice.name) ? 10 : 0) +
      ({ 'en-in': 3, 'en-gb': 2, 'en-us': 1 }[voice.lang.toLowerCase().replace('_', '-')] ?? 0) +
      (voice.localService ? 0 : 1);
    this.voice = [...voices].sort((a, b) => score(b) - score(a))[0] ?? null;
  }
}

const CLEAR = /google|premium|enhanced|natural|neural/i;
const NOVELTY =
  /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy/i;
