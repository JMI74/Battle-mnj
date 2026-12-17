/**
 * Battle M-N-J - sound effects synthesised with the Web Audio API (no audio files).
 * Browsers only allow sound after a user gesture: call unlockAudio() from a click or key handler.
 */

const MASTER_VOLUME = 0.6;
const MUTE_KEY = 'battle-mnj-muted';

let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = localStorage.getItem(MUTE_KEY) === '1';

/**
 * Creates (or resumes) the audio context. Must be called from a user gesture.
 */
export function unlockAudio() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_VOLUME;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

/**
 * Tells whether the sound is muted.
 * @returns {boolean} true when muted
 */
export function isMuted() {
  return muted;
}

/**
 * Mutes or unmutes the sound; the choice is remembered in the browser.
 * @param {boolean} value true to mute
 */
export function setMuted(value) {
  muted = value;
  localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  if (master) master.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, ctx.currentTime, 0.02);
}

/**
 * Plays a named sound effect.
 * @param {'chocolate'|'shoot'|'hit'|'gameover'|'level'} name sound to play
 */
export function playSound(name) {
  if (!ctx || muted) return;
  const fx = { chocolate: crunch, shoot: whoosh, hit: babyCry, gameover: sadTune, level: tropicalFanfare }[name];
  if (fx) fx(ctx.currentTime + 0.01);
}

// ------------------------------------------------------------------ building blocks

/**
 * Creates a gain node with an attack / exponential release envelope.
 * @param {number} start start time (audio clock)
 * @param {number} duration total duration in seconds
 * @param {number} volume peak volume
 * @param {number} [attack] attack time in seconds
 * @returns {GainNode} the envelope, already connected to the master output
 */
function envelope(start, duration, volume, attack = 0.005) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(volume, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  g.connect(master);
  return g;
}

/**
 * Plays an oscillator, optionally sliding from one frequency to another.
 * @param {{type?: string, freq: number, freqEnd?: number, start: number, duration: number,
 *          volume?: number, attack?: number, output?: AudioNode}} o tone options
 * @returns {OscillatorNode} the oscillator (already started and scheduled to stop)
 */
function tone(o) {
  const osc = ctx.createOscillator();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.freq, o.start);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, o.start + o.duration);
  const out = o.output || envelope(o.start, o.duration, o.volume ?? 0.2, o.attack);
  osc.connect(out);
  osc.start(o.start);
  osc.stop(o.start + o.duration + 0.05);
  return osc;
}

/**
 * Plays a burst of filtered white noise.
 * @param {number} start start time
 * @param {number} duration duration in seconds
 * @param {number} volume peak volume
 * @param {BiquadFilterType} filterType filter type
 * @param {number} frequency filter frequency
 */
function noise(start, duration, volume, filterType, frequency) {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = frequency;
  src.connect(filter);
  filter.connect(envelope(start, duration, volume, 0.002));
  src.start(start);
  src.stop(start + duration + 0.05);
}

// ------------------------------------------------------------------ sound effects

/**
 * Chocolate eaten: short crunchy "croc", slightly different each time.
 * @param {number} t start time
 */
function crunch(t) {
  const pitch = 0.9 + Math.random() * 0.2;
  noise(t, 0.05, 0.25, 'bandpass', 2500 * pitch);
  tone({ type: 'square', freq: 520 * pitch, freqEnd: 180, start: t, duration: 0.06, volume: 0.07 });
}

/**
 * Pacifier thrown: falling "fiou" whistle with a light breath.
 * @param {number} t start time
 */
function whoosh(t) {
  tone({ type: 'sine', freq: 1500, freqEnd: 320, start: t, duration: 0.38, volume: 0.16, attack: 0.02 });
  noise(t, 0.25, 0.05, 'highpass', 4000);
}

/**
 * First hit: two baby wails ("ouin ouin"), a sawtooth voice through a vowel-like filter.
 * @param {number} t start time
 */
function babyCry(t) {
  for (const [offset, base] of [[0, 400], [0.55, 430]]) {
    const start = t + offset;
    const duration = 0.48;
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.value = 1100;
    formant.Q.value = 1.5;
    formant.connect(envelope(start, duration, 0.35, 0.05));

    const osc = tone({ type: 'sawtooth', freq: base, start, duration, output: formant });
    osc.frequency.linearRampToValueAtTime(base * 1.35, start + 0.12);
    osc.frequency.linearRampToValueAtTime(base * 0.85, start + duration);

    // Wobbly voice.
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 7;
    depth.gain.value = 18;
    lfo.connect(depth);
    depth.connect(osc.frequency);
    lfo.start(start);
    lfo.stop(start + duration + 0.05);
  }
}

/**
 * Game over: slow descending four-note tune, the last note long and trembling.
 * @param {number} t start time
 */
function sadTune(t) {
  const notes = [[440, 0.42], [415.3, 0.42], [392, 0.42], [370, 1.2]];
  let start = t;
  for (const [freq, duration] of notes) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    filter.connect(envelope(start, duration, 0.28, 0.04));
    const osc = tone({ type: 'sawtooth', freq, start, duration, output: filter });
    if (duration > 1) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = 5;
      depth.gain.value = 6;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + duration + 0.05);
    }
    start += duration;
  }
}

/**
 * Plays one marimba-like note: a fast decaying sine with a soft upper partial.
 * @param {number} freq frequency in Hz
 * @param {number} start start time
 * @param {number} [duration] decay length
 * @param {number} [volume] peak volume
 */
function marimba(freq, start, duration = 0.3, volume = 0.22) {
  tone({ type: 'sine', freq, start, duration, volume });
  tone({ type: 'sine', freq: freq * 4, start, duration: duration * 0.3, volume: volume * 0.25 });
}

/**
 * Level completed: short, original, cheerful tropical fanfare (marimba, bass, shaker).
 * @param {number} t start time
 */
function tropicalFanfare(t) {
  const step = 0.12;
  const melody = [
    [0, 523.25], [1, 659.25], [2, 783.99], [4, 880], [5, 783.99], [6, 659.25],
    [8, 698.46], [9, 880], [10, 1046.5], [12, 1046.5, 0.6], [12, 783.99, 0.6],
  ];
  const bass = [[0, 130.81], [4, 110], [8, 87.31], [12, 130.81]];
  for (const [s, freq, d] of melody) marimba(freq, t + s * step, d || 0.3);
  for (const [s, freq] of bass) tone({ type: 'triangle', freq, start: t + s * step, duration: 0.4, volume: 0.25 });
  for (let s = 0; s <= 12; s++) noise(t + s * step, 0.04, s % 2 ? 0.05 : 0.09, 'highpass', 6000);
}
