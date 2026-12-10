// Best-effort tab capture (Chromium): getDisplayMedia with preferCurrentTab, one PNG frame
// cropped to a viewport region, or a MediaRecorder clip (optionally cropped via canvas).
// Tests and other hosts can swap the stream source with setStreamProvider().

let provider = () =>
  navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: 30 },
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
  });

export function setStreamProvider(fn) {
  provider = fn;
  stopStream();
}

export function captureSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) || provider.custom;
}

let cached = null;
let idleT = 0;
let held = false;
async function getStream() {
  if (cached && cached.getVideoTracks().some((t) => t.readyState === 'live')) return cached;
  cached = await provider();
  const track = cached.getVideoTracks()[0];
  if (track) track.addEventListener('ended', () => (cached = null));
  return cached;
}
// Keep the share alive briefly so consecutive captures don't re-prompt. A held share (the user
// allowed tab capture for this page session) stays until the page goes or they stop sharing.
function keepAlive() {
  clearTimeout(idleT);
  if (!held) idleT = setTimeout(stopStream, 90_000);
}
export function holdStream(on) {
  held = !!on;
  keepAlive();
}
export const streamLive = () => !!(cached && cached.getVideoTracks().some((t) => t.readyState === 'live'));
// Ask for the share now (inside a click), without grabbing a frame.
export async function requestStream() {
  const s = await getStream();
  keepAlive();
  return s;
}
export function stopStream() {
  if (cached) cached.getTracks().forEach((t) => t.stop());
  cached = null;
}

async function videoFor(stream) {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.srcObject = stream;
  await v.play().catch(() => {});
  if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
  return v;
}

function freshFrame(v) {
  return new Promise((resolve) => {
    let done = false;
    const fin = () => !done && ((done = true), resolve());
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => v.requestVideoFrameCallback(fin));
    setTimeout(fin, 500);
  });
}

const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function cropRect(v, region) {
  const sx = v.videoWidth / innerWidth;
  const sy = v.videoHeight / innerHeight;
  const r = region || { x: 0, y: 0, w: innerWidth, h: innerHeight };
  const x = Math.max(0, r.x);
  const y = Math.max(0, r.y);
  const w = Math.min(innerWidth - x, r.w);
  const h = Math.min(innerHeight - y, r.h);
  return { sx: x * sx, sy: y * sy, sw: w * sx, sh: h * sy, w: Math.round(w * sx), h: Math.round(h * sy) };
}

// hide/show: callbacks that remove our chrome from the frame.
export async function grabFrame({ region, hide, show }) {
  const stream = await getStream();
  keepAlive();
  const v = await videoFor(stream);
  try {
    hide();
    await raf2();
    await freshFrame(v);
    const c = cropRect(v, region);
    const canvas = document.createElement('canvas');
    canvas.width = c.w;
    canvas.height = c.h;
    canvas.getContext('2d').drawImage(v, c.sx, c.sy, c.sw, c.sh, 0, 0, c.w, c.h);
    show();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return { blob, width: c.w, height: c.h };
  } finally {
    show();
    v.srcObject = null;
  }
}

// Returns a controller { stop(): Promise<{blob, width, height, duration}> }.
export async function startRecording({ region, maxMs = 30_000, onTick }) {
  const stream = await getStream();
  clearTimeout(idleT);
  const v = await videoFor(stream);
  const c = cropRect(v, region);
  const canvas = document.createElement('canvas');
  canvas.width = c.w;
  canvas.height = c.h;
  const ctx = canvas.getContext('2d');
  let raf = 0;
  const draw = () => {
    ctx.drawImage(v, c.sx, c.sy, c.sw, c.sh, 0, 0, c.w, c.h);
    raf = requestAnimationFrame(draw);
  };
  draw();
  const out = canvas.captureStream(30);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  const rec = new MediaRecorder(out, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
  const started = performance.now();
  rec.start(250);
  const tick = setInterval(() => onTick && onTick((performance.now() - started) / 1000), 250);
  let stopping = null;
  const stop = () => {
    if (stopping) return stopping;
    stopping = new Promise((resolve) => {
      rec.onstop = () => {
        cancelAnimationFrame(raf);
        clearInterval(tick);
        clearTimeout(limit);
        out.getTracks().forEach((t) => t.stop());
        v.srcObject = null;
        keepAlive();
        const type = (rec.mimeType || 'video/webm').split(';')[0];
        resolve({ blob: new Blob(chunks, { type }), width: c.w, height: c.h, duration: (performance.now() - started) / 1000 });
      };
      rec.stop();
    });
    return stopping;
  };
  const limit = setTimeout(stop, maxMs);
  return { stop };
}
