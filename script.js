'use strict';
// Color Space Explorer & Adjuster — plain Canvas + vanilla JS, no build step.

const $ = id => document.getElementById(id);
const cOrig = $('cOrig'), cMap = $('cMap'), cRes = $('cRes'), cCurve = $('cCurve');
const ctl = ['hShift', 'sScale', 'vScale', 'noise', 'mHue', 'mTol', 'mSat'].reduce((o, k) => (o[k] = $(k), o), {});
const DEFAULTS = { hShift: 0, sScale: 100, vScale: 100, noise: 4, mHue: 0, mTol: 25, mSat: 0 };

let W = 360, H = 270;
let base = null;               // clean RGBA pixels of the loaded image
let src, Hh, Ss, Vv, Cc, hueVar, curve; // noisy source + per-pixel HSV / chroma / local hue variance
let pick = null;               // {x, y} of inspected pixel
let sample = 'still';

// ---------- color conversions (r,g,b in 0..255; h in deg, s,v in 0..1) ----------
function rgb2hsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
  let h = 0;
  if (c > 0) {
    if (max === r) h = 60 * (((g - b) / c) % 6);
    else if (max === g) h = 60 * ((b - r) / c + 2);
    else h = 60 * ((r - g) / c + 4);
    if (h < 0) h += 360;
  }
  return [h, max ? c / max : 0, max / 255];
}
function hsv2rgb(h, s, v) {
  const c = v * s, hp = (h % 360 + 360) % 360 / 60, x = c * (1 - Math.abs(hp % 2 - 1)), m = v - c;
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
function rgb2cmyk(r, g, b) {
  const k = 1 - Math.max(r, g, b) / 255;
  if (k >= 1) return [0, 0, 0, 1];
  return [(1 - r / 255 - k) / (1 - k), (1 - g / 255 - k) / (1 - k), (1 - b / 255 - k) / (1 - k), k];
}

// ---------- seeded noise so sliders don't make the image "boil" ----------
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function gaussFactory(seed) {
  const rnd = mulberry32(seed);
  return () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

// ---------- procedural sample images (offline, no file:// canvas tainting) ----------
function makeSample(name) {
  W = 360; H = 270;
  const img = new ImageData(W, H), d = img.data;
  const put = (i, r, g, b) => { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; };
  const clamp = v => Math.max(0, Math.min(255, v));

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let r, g, b;
    if (name === 'still') {
      // near-neutral wall + white table, shaded fruit with white specular highlights
      if (y < 170) { const t = 205 - y * 0.25; [r, g, b] = [t + 3, t + 1, t - 2]; }
      else { const t = 236 - (y - 170) * 0.1; [r, g, b] = [t, t, t]; }
      if (y > 205 && y < 215 && x > 40 && x < 330) { r *= 0.85; g *= 0.85; b *= 0.85; } // soft gray shadow
      const objs = [
        { cx: 90, cy: 165, rad: 48, col: [200, 30, 35] },   // apple
        { cx: 185, cy: 175, rad: 40, col: [240, 140, 20] }, // orange
        { cx: 275, cy: 170, rad: 44, col: [90, 170, 40] },  // lime
        { cx: 150, cy: 225, rad: 26, col: [40, 80, 200] },  // plum
      ];
      for (const o of objs) {
        const dx = (x - o.cx) / o.rad, dy = (y - o.cy) / o.rad, rr = dx * dx + dy * dy;
        if (rr < 1) {
          const nz = Math.sqrt(1 - rr), lam = Math.max(0, -0.45 * dx - 0.55 * dy + 0.7 * nz);
          const shade = 0.25 + 0.75 * lam, spec = Math.pow(Math.max(0, lam), 40) * 255;
          [r, g, b] = o.col.map(c => c * shade + spec);
        }
      }
    } else if (name === 'sky') {
      const hor = 175;
      if (y < hor) {
        const t = y / hor;
        r = 40 + 200 * t * t; g = 90 + 110 * t; b = 200 + 40 * t;
        if (t > 0.85) { const u = (t - 0.85) / 0.15; r += 30 * u; g += 0 * u; b -= 90 * u; }
        // clouds: sum of soft blobs -> white / light gray (low saturation)
        let cl = 0;
        for (const [cx, cy, s] of [[70, 50, 30], [105, 42, 26], [130, 55, 24], [240, 85, 34], [280, 78, 28], [310, 92, 22], [190, 125, 20], [215, 120, 18]]) {
          const q = ((x - cx) ** 2 + ((y - cy) * 1.8) ** 2) / (s * s); cl += Math.exp(-q);
        }
        cl = Math.min(1, cl * 1.3);
        const cv = 245 - 40 * Math.max(0, (y - 40) / 120);
        r = r * (1 - cl) + cv * cl; g = g * (1 - cl) + cv * cl; b = b * (1 - cl) + (cv + 2) * cl;
        // sun
        const sd = Math.hypot(x - 300, y - 160);
        if (sd < 14) [r, g, b] = [255, 250, 235];
      } else {
        const t = (y - hor) / (H - hor);
        r = 30 + 20 * (1 - t); g = 50 + 25 * (1 - t); b = 70 + 30 * (1 - t);
        const glint = Math.exp(-((x - 300) ** 2) / 300) * (0.5 + 0.5 * Math.sin(y * 1.7)) * (1 - t);
        r += 200 * glint; g += 170 * glint; b += 120 * glint;
      }
    } else { // wheel
      // hue wheel: hue = angle, sat = radius (white center); gray ramp; red->gray saturation ramp
      const dx = x - 110, dy = y - 110, rad = Math.hypot(dx, dy);
      [r, g, b] = [128, 128, 128];
      if (rad < 95) [r, g, b] = hsv2rgb(Math.atan2(dy, dx) * 180 / Math.PI + 180, rad / 95, 1);
      if (x > 225 && x < 345 && y > 20 && y < 200) {
        const s = 1 - (y - 20) / 180;
        [r, g, b] = hsv2rgb(x < 265 ? 0 : x < 305 ? 120 : 220, s, 0.85);
      }
      if (y >= 222 && y < 258 && x >= 15 && x < 345) { const v = (x - 15) / 330 * 255; [r, g, b] = [v, v, v]; }
    }
    put(i, clamp(r), clamp(g), clamp(b));
  }
  return img;
}

// ---------- pipeline ----------
function setSize(c) { c.width = W; c.height = H; }

function computeSource() {
  const sigma = +ctl.noise.value, gauss = gaussFactory(1234), n = W * H;
  src = new Uint8ClampedArray(base.data);
  if (sigma > 0) for (let i = 0; i < src.length; i++) if ((i & 3) !== 3) src[i] = base.data[i] + sigma * gauss();
  Hh = new Float32Array(n); Ss = new Float32Array(n); Vv = new Float32Array(n); Cc = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const [h, s, v] = rgb2hsv(src[i], src[i + 1], src[i + 2]);
    Hh[p] = h; Ss[p] = s; Vv[p] = v;
    Cc[p] = Math.max(src[i], src[i + 1], src[i + 2]) - Math.min(src[i], src[i + 1], src[i + 2]);
  }
  // local circular variance of hue: 1 - |mean(e^{iθ})| over 5x5 (unweighted, which is exactly what goes wrong)
  const cs = new Float32Array(n), sn = new Float32Array(n);
  for (let p = 0; p < n; p++) { const a = Hh[p] * Math.PI / 180; cs[p] = Math.cos(a); sn[p] = Math.sin(a); }
  hueVar = new Float32Array(n);
  const R = 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sc = 0, ss = 0, k = 0;
    for (let yy = Math.max(0, y - R); yy <= Math.min(H - 1, y + R); yy++)
      for (let xx = Math.max(0, x - R); xx <= Math.min(W - 1, x + R); xx++) { const q = yy * W + xx; sc += cs[q]; ss += sn[q]; k++; }
    hueVar[y * W + x] = 1 - Math.hypot(sc, ss) / k;
  }
  // curve: mean hue variance per saturation bin
  const B = 20, sum = new Float64Array(B), cnt = new Uint32Array(B);
  for (let p = 0; p < n; p++) { const b = Math.min(B - 1, Ss[p] * B | 0); sum[b] += hueVar[p]; cnt[b]++; }
  curve = Array.from(sum, (s, b) => cnt[b] ? s / cnt[b] : null);
}

function hueDist(a, b) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
function inMask(p) { return Ss[p] * 100 >= +ctl.mSat.value && hueDist(Hh[p], +ctl.mHue.value) <= +ctl.mTol.value; }

function heat(t) { // dark -> purple -> orange -> yellow
  t = Math.max(0, Math.min(1, t));
  const stops = [[0, 0, 4], [120, 28, 109], [237, 105, 37], [252, 255, 164]];
  const f = t * 3, i = Math.min(2, f | 0), u = f - i, a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

function adjustPixel(p) {
  const s = Math.min(1, Ss[p] * ctl.sScale.value / 100), v = Math.min(1, Vv[p] * ctl.vScale.value / 100);
  return hsv2rgb(Hh[p] + +ctl.hShift.value, s, v);
}

function render() {
  for (const k of Object.keys(ctl)) $('o' + { hShift: 'H', sScale: 'S', vScale: 'V', noise: 'N', mHue: 'Mh', mTol: 'Mt', mSat: 'Ms' }[k]).textContent =
    ctl[k].value + ({ hShift: '°', sScale: '%', vScale: '%', mHue: '°', mTol: '°', mSat: '%' }[k] || '');
  const n = W * H, mode = $('mapMode').value, only = $('onlyMask').checked;
  const orig = new ImageData(new Uint8ClampedArray(src), W, H);
  const map = new ImageData(W, H), res = new ImageData(W, H), m = map.data, r = res.data;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    let c;
    if (mode === 'var') c = heat(hueVar[p]);
    else if (mode === 'hue') c = hsv2rgb(Hh[p], 1, 1);
    else if (mode === 'sat') c = [Ss[p] * 255, Ss[p] * 255, Ss[p] * 255];
    else c = inMask(p) ? [255, 255, 255] : [0, 0, 0];
    m[i] = c[0]; m[i + 1] = c[1]; m[i + 2] = c[2]; m[i + 3] = 255;
    const a = !only || inMask(p) ? adjustPixel(p) : [src[i], src[i + 1], src[i + 2]];
    r[i] = a[0]; r[i + 1] = a[1]; r[i + 2] = a[2]; r[i + 3] = 255;
  }
  cOrig.getContext('2d').putImageData(orig, 0, 0);
  cMap.getContext('2d').putImageData(map, 0, 0);
  cRes.getContext('2d').putImageData(res, 0, 0);
  if (pick) for (const c of [cOrig, cMap, cRes]) {
    const g = c.getContext('2d');
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.arc(pick.x + .5, pick.y + .5, 6, 0, 7); g.stroke();
    g.strokeStyle = '#000'; g.beginPath(); g.arc(pick.x + .5, pick.y + .5, 7.5, 0, 7); g.stroke();
  }
  drawCurve();
  inspect();
}

function drawCurve() {
  const g = cCurve.getContext('2d'), w = cCurve.width, h = cCurve.height, L = 38, B = 22, T = 10;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#999'; g.font = '11px system-ui'; g.strokeStyle = '#444';
  for (let k = 0; k <= 4; k++) { const y = T + (h - B - T) * (1 - k / 4); g.beginPath(); g.moveTo(L, y); g.lineTo(w - 4, y); g.stroke(); g.fillText((k / 4).toFixed(2), 4, y + 4); }
  const bw = (w - L - 4) / curve.length, thr = +ctl.mSat.value / 100;
  curve.forEach((v, b) => {
    if (v == null) return;
    const bh = (h - B - T) * v;
    g.fillStyle = (b + 0.5) / curve.length < thr ? '#5a5a5a' : '#ed6925';
    g.fillRect(L + b * bw + 1, T + (h - B - T) - bh, bw - 2, bh);
  });
  g.fillStyle = '#999';
  for (let k = 0; k <= 4; k++) g.fillText((k * 25) + '%', Math.min(w - 30, L + (w - L - 4) * k / 4 - 8), h - 6);
  g.fillText('mean 5×5 hue circular variance per saturation bin', L + 4, T + 12);
}

function fmtRow(label, r, g, b) {
  const [h, s, v] = rgb2hsv(r, g, b), [C, M, Y, K] = rgb2cmyk(r, g, b), pc = x => (x * 100).toFixed(0) + '%';
  return `<tr><th>${label} <span class="sw" style="background:rgb(${r | 0},${g | 0},${b | 0})"></span></th></tr>
    <tr><td>RGB</td><td>${r | 0}, ${g | 0}, ${b | 0}</td></tr>
    <tr><td>CMYK</td><td>${pc(C)}, ${pc(M)}, ${pc(Y)}, ${pc(K)}</td></tr>
    <tr><td>HSV</td><td>${h.toFixed(1)}°, ${pc(s)}, ${pc(v)}</td></tr>`;
}

function inspect() {
  if (!pick) return;
  const p = pick.y * W + pick.x, i = p * 4, [ar, ag, ab] = adjustPixel(p);
  const c = Cc[p], sens = c > 0 ? 60 / c : Infinity, unstable = sens > 5;
  $('inspect').innerHTML = `<p>Pixel (${pick.x}, ${pick.y})</p><table>
    ${fmtRow('Original', src[i], src[i + 1], src[i + 2])}
    ${fmtRow('Result', Math.round(ar), Math.round(ag), Math.round(ab))}
    <tr><th>Hue stability</th></tr>
    <tr><td>Chroma C</td><td>${c} / 255</td></tr>
    <tr><td>±1 level →</td><td class="${unstable ? 'warn' : 'ok'}">up to ${isFinite(sens) ? sens.toFixed(1) + '°' : 'undefined (gray)'} hue change</td></tr>
    <tr><td>5×5 hue var.</td><td class="${hueVar[p] > 0.3 ? 'warn' : 'ok'}">${hueVar[p].toFixed(3)} ${hueVar[p] > 0.3 ? '(noisy)' : '(stable)'}</td></tr>
    <tr><td>In mask</td><td>${inMask(p) ? 'yes' : 'no'}</td></tr></table>`;
}

// ---------- wiring ----------
function load(imgData) {
  base = imgData; pick = null;
  [cOrig, cMap, cRes].forEach(setSize);
  $('inspect').innerHTML = '<p class="muted">Click a pixel.</p>';
  computeSource(); render();
}
function loadSample(name) {
  sample = name;
  document.querySelectorAll('[data-sample]').forEach(b => b.classList.toggle('active', b.dataset.sample === name));
  load(makeSample(name));
}

document.querySelectorAll('[data-sample]').forEach(b => b.onclick = () => loadSample(b.dataset.sample));
$('reset').onclick = () => {
  for (const k in DEFAULTS) ctl[k].value = DEFAULTS[k];
  $('mapMode').value = 'var'; $('onlyMask').checked = false;
  loadSample(sample);
};
ctl.noise.oninput = () => { computeSource(); render(); };
for (const k of ['hShift', 'sScale', 'vScale', 'mHue', 'mTol', 'mSat']) ctl[k].oninput = render;
$('mapMode').onchange = render; $('onlyMask').onchange = render;

for (const c of [cOrig, cMap, cRes]) c.addEventListener('click', e => {
  const rc = c.getBoundingClientRect();
  pick = { x: Math.min(W - 1, Math.floor((e.clientX - rc.left) / rc.width * W)), y: Math.min(H - 1, Math.floor((e.clientY - rc.top) / rc.height * H)) };
  render();
});

$('file').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image();
  img.onload = () => {
    // shortcut: downscale to 360px wide so per-slider recompute stays real-time; raise if you need full resolution
    const sc = Math.min(1, 360 / img.width, 360 / img.height);
    W = Math.max(1, Math.round(img.width * sc)); H = Math.max(1, Math.round(img.height * sc));
    const t = document.createElement('canvas'); t.width = W; t.height = H;
    const g = t.getContext('2d'); g.drawImage(img, 0, 0, W, H);
    document.querySelectorAll('[data-sample]').forEach(b => b.classList.remove('active'));
    load(g.getImageData(0, 0, W, H));
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => alert('Could not decode that image.');
  img.src = URL.createObjectURL(f);
};

// ---------- self-check of conversions (see console) ----------
(function selfTest() {
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
  console.assert(rgb2hsv(255, 0, 0)[0] === 0 && rgb2hsv(0, 255, 0)[0] === 120 && rgb2hsv(0, 0, 255)[0] === 240, 'hue primaries');
  console.assert(rgb2hsv(128, 128, 128)[1] === 0, 'gray saturation 0');
  for (const [r, g, b] of [[12, 200, 77], [255, 255, 0], [3, 4, 250], [90, 90, 91]]) {
    const back = hsv2rgb(...rgb2hsv(r, g, b));
    console.assert(near(back[0], r, 1e-3) && near(back[1], g, 1e-3) && near(back[2], b, 1e-3), 'hsv roundtrip', r, g, b);
  }
  const k = rgb2cmyk(0, 255, 255);
  console.assert(near(k[0], 1) && near(k[1], 0) && near(k[2], 0) && near(k[3], 0), 'cmyk cyan');
  console.assert(hueDist(350, 10) === 20, 'hue wraparound');
})();

loadSample('still');
