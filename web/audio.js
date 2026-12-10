// Microphone with automatic stop (the child taps once, speaks, and it ends by itself), playback, and waveforms.

let ctx = null;
let stream = null;
let node = null;
let source = null;
const bufCache = new Map();

export function audioCtx() {
  ctx ||= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor('tap', Tap);`;

async function ensureMic() {
  const c = audioCtx();
  if (!stream || stream.getTracks().every((t) => t.readyState === 'ended')) {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    source = c.createMediaStreamSource(stream);
  }
  if (!node) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await c.audioWorklet.addModule(url);
    node = new AudioWorkletNode(c, 'tap');
    source.connect(node);
    // keep the graph pulling without making sound
    const mute = c.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(c.destination);
  }
  return c;
}

export async function micReady() {
  try {
    await ensureMic();
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Record one word. Resolves with { pcm16k, heardSpeech }.
 * onLevel(0..1) is called ~50x a second for the glowing ring; stop() ends early.
 */
export function record({ onLevel = () => {}, onSpeech = () => {}, maxMs = 6000, quietMs = 850, waitMs = 5000 } = {}) {
  let stopNow = null;
  const done = (async () => {
    const c = await ensureMic();
    const rate = c.sampleRate;
    const chunks = [];
    let floor = 0.004;
    let started = false;
    let lastLoud = 0;
    let t = 0;
    let frames = 0;
    return await new Promise((resolve) => {
      const finish = () => {
        node.port.onmessage = null;
        clearTimeout(timer);
        const total = chunks.reduce((a, b) => a + b.length, 0);
        const all = new Float32Array(total);
        let o = 0;
        for (const ch of chunks) { all.set(ch, o); o += ch.length; }
        resolve({ pcm16k: downsample(all, rate, 16000), heardSpeech: started });
      };
      stopNow = finish;
      const timer = setTimeout(finish, maxMs + 400);
      let acc = 0, n = 0;
      node.port.onmessage = (e) => {
        const ch = e.data;
        chunks.push(ch);
        frames += ch.length;
        for (const x of ch) acc += x * x;
        n += ch.length;
        if (n < rate * 0.02) return; // 20 ms windows
        const rms = Math.sqrt(acc / n);
        acc = 0; n = 0;
        t = (frames / rate) * 1000;
        if (!started && t < 250) floor = Math.max(0.002, floor * 0.7 + rms * 0.3);
        const th = Math.max(0.012, floor * 3.2);
        onLevel(Math.min(1, rms / 0.12));
        if (rms > th) {
          if (!started) { started = true; onSpeech(); }
          lastLoud = t;
        }
        if (started && t - lastLoud > quietMs) finish();
        else if (!started && t > waitMs) finish();
        else if (t > maxMs) finish();
      };
    });
  })();
  return { done, stop: () => stopNow && stopNow() };
}

function downsample(a, from, to) {
  if (from === to) return a;
  const r = from / to;
  const n = Math.floor(a.length / r);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = Math.floor(i * r), e = Math.min(a.length, Math.floor((i + 1) * r));
    let sum = 0;
    for (let k = s; k < e; k++) sum += a[k];
    o[i] = sum / Math.max(1, e - s);
  }
  return o;
}

export async function loadSound(url) {
  if (bufCache.has(url)) return bufCache.get(url);
  const p = (async () => {
    const r = await fetch(url, { headers: { 'x-client': localStorage.getItem('md-device') || '' } });
    if (!r.ok) throw new Error('Could not load the voice');
    return await audioCtx().decodeAudioData(await r.arrayBuffer());
  })();
  bufCache.set(url, p);
  p.catch(() => bufCache.delete(url));
  return p;
}

let playing = null;
export function stopPlayback() {
  if (playing) try { playing.stop(); } catch {}
  playing = null;
}
export async function play(url, { onEnd } = {}) {
  const buf = await loadSound(url);
  const c = audioCtx();
  if (playing) try { playing.stop(); } catch {}
  const s = c.createBufferSource();
  s.buffer = buf;
  s.connect(c.destination);
  s.onended = () => { if (playing === s) playing = null; onEnd && onEnd(); };
  s.start();
  playing = s;
  return buf;
}

/** Envelope of a signal in `bins` buckets, trimmed of silence, scaled 0..1. */
export function envelope(data, bins = 80) {
  let s = 0, e = data.length - 1;
  const th = 0.02 * Math.max(...sampleAbs(data));
  while (s < e && Math.abs(data[s]) < th) s++;
  while (e > s && Math.abs(data[e]) < th) e--;
  const seg = data.subarray(s, e + 1);
  const out = new Float32Array(bins);
  const step = seg.length / bins;
  for (let i = 0; i < bins; i++) {
    let m = 0;
    const a = Math.floor(i * step), b = Math.floor((i + 1) * step);
    for (let k = a; k < b; k++) m = Math.max(m, Math.abs(seg[k]));
    out[i] = m;
  }
  const mx = Math.max(...out, 1e-6);
  return out.map((x) => Math.pow(x / mx, 0.7));
}
function sampleAbs(d) {
  const r = [];
  for (let i = 0; i < d.length; i += 97) r.push(Math.abs(d[i]));
  return r.length ? r : [0];
}
