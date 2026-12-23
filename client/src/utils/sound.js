// Short beeps for the scanner. Browsers only allow sound after a tap, so call
// `unlockSound()` from a click handler first.
let context = null;

export function unlockSound() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  context = context || new AudioContext();
  context.resume().catch(() => {});
}

const tone = (frequency, start, seconds) => {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.25, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
};

/** One high beep for "let them in", two low ones for "stop". */
export function playResult(ok) {
  if (context?.state !== "running") return;
  const now = context.currentTime;
  if (ok) tone(880, now, 0.2);
  else {
    tone(220, now, 0.25);
    tone(220, now + 0.3, 0.35);
  }
}
