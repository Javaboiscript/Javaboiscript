const fs = require('node:fs');
const path = require('node:path');
const sprites = require('./sprites/fighters.json');

// ---------------------------------------------------------------------------------------------
// Layout. The bottom contribution row is the "street": its squares are the floor everyone fights
// on, so a blast that removes squares leaves a real gap. Floating squares above are perches.
// ---------------------------------------------------------------------------------------------
const CELL = 11;
const STEP = 14;
const LEFT = 20;
const TOP = 88;
const FLOOR = TOP + 6 * STEP + CELL;
const BOTTOM = FLOOR + 12;
const DAY = 86400000;
const DUR = 60; // loop length in seconds
const REBUILD = 52; // when the restore sweep starts
const user = process.env.GH_USER || 'Javaboiscript';

const themes = {
  dark: {
    background: '#0d1117', levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
    cable: '#ffd45d', tracer: '#fff3b0', enemy: '#ff4d4d', smoke: '#98a2ae', smokeOp: 0.5,
    ring: '#ffe9a8', edge: '#0d1117', frag: '#6b7480',
  },
  light: {
    background: '#ffffff', levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
    cable: '#956000', tracer: '#d9480f', enemy: '#c92a2a', smoke: '#6b7480', smokeOp: 0.45,
    ring: '#d9480f', edge: '#ffffff', frag: '#4a5260',
  },
};

async function fetchCalendar() {
  const response = await fetch(`https://github.com/users/${encodeURIComponent(user)}/contributions`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  const html = await response.text();
  const days = new Map();
  for (const [cell] of html.matchAll(/<td\b[^>]*\bdata-date="\d{4}-\d{2}-\d{2}"[^>]*>/g)) {
    const date = cell.match(/\bdata-date="([^"]+)"/)[1];
    const level = cell.match(/\bdata-level="([0-4])"/)?.[1];
    if (level === undefined) throw new Error(`Missing contribution level for ${date}`);
    days.set(date, Number(level));
  }
  const dates = [...days.keys()].sort();
  const start = Date.parse(dates[0]);
  const end = Date.parse(dates.at(-1));
  if (dates.length < 350 || dates.length > 370 || (end - start) / DAY !== dates.length - 1) {
    throw new Error(`Expected a full year of contributions, received ${dates.length} days`);
  }
  const first = start - new Date(start).getUTCDay() * DAY;
  const weeks = Array.from({ length: Math.floor((end - first) / (7 * DAY)) + 1 }, () => Array(7).fill(null));
  for (const date of dates) {
    const offset = (Date.parse(date) - first) / DAY;
    weeks[Math.floor(offset / 7)][offset % 7] = days.get(date);
  }
  return { weeks, date: dates.at(-1) };
}

const columnX = column => LEFT + column * STEP + Math.floor(CELL / 2);
const rowY = row => TOP + row * STEP;
const f2 = value => Number(value.toFixed(2));

// ---------------------------------------------------------------------------------------------
// SMIL helpers. Every animated attribute is one track of {t, v} points on the shared loop clock.
// ---------------------------------------------------------------------------------------------
function track(attribute, points, discrete = false) {
  const tag = attribute === 'transform'
    ? 'animateTransform attributeName="transform" type="translate"'
    : `animate attributeName="${attribute}"`;
  const keys = [];
  const push = (t, v) => {
    const k = Number((Math.min(DUR, Math.max(0, t)) / DUR).toFixed(5));
    if (keys.length && keys.at(-1).k === k) keys.at(-1).v = v;
    else keys.push({ k, v });
  };
  const sorted = [...points].sort((a, b) => a.t - b.t);
  if (sorted[0].t > 0) push(0, sorted[0].v);
  for (const { t, v } of sorted) push(t, v);
  if (keys.at(-1).k < 1) push(DUR, sorted.at(-1).v);
  const times = keys.map(({ k }) => k).join(';');
  const values = keys.map(({ v }) => (Array.isArray(v) ? v.map(f2).join(' ') : f2(v))).join(';');
  return `<${tag} dur="${DUR}s" repeatCount="indefinite" calcMode="${discrete ? 'discrete' : 'linear'}" keyTimes="${times}" values="${values}"/>`;
}
const fade = (t0, t1, peak = 1) => [{ t: 0, v: 0 }, { t: t0, v: 0 }, { t: t0 + 0.01, v: peak }, { t: t1, v: 0 }];
const window_ = (windows) => {
  const points = [{ t: 0, v: 0 }];
  for (const [a, b] of windows) points.push({ t: a, v: 1 }, { t: b, v: 0 });
  return points;
};

// ---------------------------------------------------------------------------------------------
// Sprites
// ---------------------------------------------------------------------------------------------
function runsToPaths(rows, x, colorOf) {
  const paths = new Map();
  rows.forEach((row, y) => {
    for (let i = 0; i < row.length;) {
      const ch = row[i];
      let end = i + 1;
      while (row[end] === ch) end++;
      if (ch !== '.') {
        const color = colorOf(ch);
        paths.set(color, (paths.get(color) || '') + `M${x + i} ${y - rows.length}h${end - i}v1h${i - end}z`);
      }
      i = end;
    }
  });
  return [...paths].map(([color, d]) => `<path fill="${color}" d="${d}"/>`).join('');
}

const botPalette = { K: '#14161c', B: '#6b7686', L: '#aab4c3', D: '#3a4150', R: '#ff4040', Y: '#ffd23f' };
const botArt = {
  'bot-0': [
    '.....Y.....', '..KKKKKKK..', '.KLLLLLLLK.', '.KBRRBRRBK.', '.KBBBBBBBK.',
    '..KKKKKKK..', '.KDBBBBBDK.', 'KBKDDDDDKBK', '.KD.KKK.DK.', '.KK.....KK.',
  ],
  'bot-1': [
    '.....Y.....', '..KKKKKKK..', '.KLLLLLLLK.', '.KBRRBRRBK.', '.KBBBBBBBK.',
    '..KKKKKKK..', '.KDBBBBBDK.', 'KBKDDDDDKBK', '..KDKKKDK..', '...KK.KK...',
  ],
  'drone-0': [
    'KKK.....KKK', '.KKKKKKKKK.', 'KLBBBBBBBLK', 'KBBRRBRRBBK', '.KBBBBBBBK.', '..KKDDDKK..', '...K.Y.K...',
  ],
  'drone-1': [
    '.K.......K.', '.KKKKKKKKK.', 'KLBBBBBBBLK', 'KBBRRBRRBBK', '.KBBBBBBBK.', '..KKDDDKK..', '...K.Y.K...',
  ],
};

function spriteDefinitions() {
  const fighters = Object.entries(sprites).flatMap(([name, { colors, frames }]) => frames.map(({ x, rows }, frame) =>
    `<g id="${name}-${frame}">${runsToPaths(rows, x, ch => colors[parseInt(ch, 18)])}</g>`));
  const bots = Object.entries(botArt).map(([name, rows]) =>
    `<g id="${name}">${runsToPaths(rows, -5, ch => botPalette[ch])}</g>`);
  return [...fighters, ...bots].join('\n');
}

// Pixel anchors on a fighter frame (sprite space: x from the centre, y up from the feet, negative).
function extent(name, frameIndex, better) {
  const { x, rows } = sprites[name].frames[frameIndex];
  let best = null;
  rows.forEach((row, y) => [...row].forEach((ch, c) => {
    if (ch === '.') return;
    const p = { x: x + c + 0.5, y: y - rows.length + 0.5 };
    if (!best || better(p, best)) best = p;
  }));
  return best;
}
const MUZZLE = {
  12: extent('courier', 12, (p, b) => p.x > b.x || (p.x === b.x && p.y < b.y)),
  13: extent('courier', 13, (p, b) => p.x > b.x),
  8: extent('courier', 8, (p, b) => p.y < b.y || (p.y === b.y && p.x > b.x)),
};

// ---------------------------------------------------------------------------------------------
// The scene: one deterministic timeline, built per theme.
// ---------------------------------------------------------------------------------------------
function scene({ weeks: rawWeeks, date }, th, lay) {
  // a mirrored day is simulated on reversed terrain, then flipped back when drawn
  const weeks = lay.mirror ? [...rawWeeks].reverse() : rawWeeks;
  const N = weeks.length;
  const lim = c => Math.min(N - 2, Math.max(1, c));
  const S = c => lim(lay.h0 + (c - 3) * lay.k); // story column -> this day's column
  const Sc = c => Math.round(S(c));
  const G = rowY(6);
  const X = columnX;
  const width = (N - 1) * STEP + CELL + 2 * LEFT;
  const colOf = px => Math.round((px - LEFT - Math.floor(CELL / 2)) / STEP);

  let seed = lay.seed;
  const rnd = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let z = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const R = (a, b) => a + (b - a) * rnd();

  const layers = { cells: [], embers: [], bots: [], actors: [], cable: [], fx: [], smoke: [] };
  const fxl = layers.fx;
  const shakes = [];
  const warnings = [];

  // ----------------------------- generic effects -----------------------------
  const ballistic = (x, y, vx, vy, t, life, g = 320, n = 5) => {
    const xs = [];
    const ys = [];
    for (let i = 0; i <= n; i++) {
      const s = (life * i) / n;
      xs.push({ t: t + s, v: x + vx * s });
      ys.push({ t: t + s, v: y + vy * s + 0.5 * g * s * s });
    }
    return [xs, ys];
  };
  const chunk = (px, py, t, fill, size = 2.6, life = 0.9) => {
    const [xs, ys] = ballistic(px, py, R(-48, 48), -R(40, 125), t, life);
    fxl.push(`<rect width="${size}" height="${size}" fill="${fill}" stroke="${th.edge}" stroke-width=".4" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', fade(t, t + life))}</rect>`);
  };
  const puff = (px, py, t, r0, r1, rise, life, drift, op = th.smokeOp) => {
    layers.smoke.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(r0)}" fill="${th.smoke}" opacity="0">${track('cx', [{ t, v: px }, { t: t + life, v: px + drift }])}${track('cy', [{ t, v: py }, { t: t + life, v: py - rise }])}${track('r', [{ t, v: r0 }, { t: t + life, v: r1 }])}${track('opacity', [{ t: 0, v: 0 }, { t, v: 0 }, { t: t + 0.12, v: op }, { t: t + life, v: 0 }])}</circle>`);
  };
  const spark = (px, py, t, n = 3) => {
    fxl.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="3" fill="${th.tracer}" opacity="0">${track('opacity', fade(t, t + 0.1))}${track('r', [{ t, v: 1.5 }, { t: t + 0.1, v: 4 }])}</circle>`);
    for (let i = 0; i < n; i++) {
      const [xs, ys] = ballistic(px, py, R(-60, 60), -R(10, 70), t, 0.3, 300, 3);
      fxl.push(`<rect width="1.6" height="1.6" fill="#ffd45d" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', fade(t, t + 0.3))}</rect>`);
    }
  };
  function shake(t, mag, dur) {
    const n = Math.max(2, Math.round(dur / 0.05));
    for (let i = 0; i < n; i++) {
      const k = 1 - i / n;
      shakes.push({ t: t + i * 0.05, v: [(i % 2 ? 1 : -1) * mag * k, (i % 3 ? -0.5 : 0.5) * mag * k] });
    }
    shakes.push({ t: t + dur, v: [0, 0] });
  }
  function explode(px, py, t, s, extra = {}) {
    const d = 0.28 + s * 0.01;
    const ball = (radius, fill, life) => fxl.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(radius * 0.4)}" fill="${fill}" opacity="0">${track('r', [{ t, v: radius * 0.4 }, { t: t + life * 0.4, v: radius }, { t: t + life, v: radius * 1.1 }])}${track('opacity', fade(t, t + life))}</circle>`);
    ball(s, '#ff5a1f', d);
    ball(s * 0.72, '#ffb52e', d * 0.85);
    ball(s * 0.4, '#fff3b0', d * 0.6);
    if (s >= 14 || extra.ring) {
      fxl.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(s * 0.5)}" fill="none" stroke="${th.ring}" stroke-width="1.6" opacity="0">${track('r', [{ t, v: s * 0.5 }, { t: t + d * 2, v: s * 2.3 }])}${track('opacity', fade(t, t + d * 2, 0.9))}</circle>`);
    }
    const sparks = 3 + Math.round(s / 4);
    for (let i = 0; i < sparks; i++) {
      const a = R(-Math.PI, 0.25);
      const v = (30 + rnd() * 70) * (0.6 + s / 28);
      const life = 0.45 + rnd() * 0.5;
      const [xs, ys] = ballistic(px, py, Math.cos(a) * v, Math.sin(a) * v, t, life, 280, 4);
      fxl.push(`<rect width="2" height="2" fill="${rnd() > 0.5 ? '#ffd45d' : '#ff8a2a'}" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', fade(t, t + life))}</rect>`);
    }
    for (let i = 0; i < 1 + Math.round(s / 8); i++) chunk(px + R(-s / 3, s / 3), py, t, th.frag, 2 + rnd() * 1.5, 0.8 + rnd() * 0.5);
    for (let i = 0; i < 2 + Math.round(s / 9); i++) {
      const r1 = Math.min(34, s * (0.7 + rnd() * 0.5));
      puff(px + R(-s / 2, s / 2), py - R(0, s * 0.4), t + 0.05 + rnd() * 0.15, s * 0.3, r1, 16 + s * 1.1 + R(0, 14), Math.min(4.8, 1.5 + s * 0.06 + rnd()), R(-14, 14));
    }
  }

  // ----------------------------- terrain damage -----------------------------
  const holes = new Map();
  const breakTile = (c, r, t) => {
    if (c < 0 || c >= N || weeks[c][r] === null) return false;
    const key = c * 8 + r;
    if (holes.has(key)) return false;
    holes.set(key, t);
    const px = LEFT + c * STEP + CELL / 2;
    const py = rowY(r) + CELL / 2;
    if (r === 6 || rnd() > 0.5) chunk(px + R(-3, 3), py, t, th.levels[Math.max(1, weeks[c][r])]);
    return true;
  };
  function crater(center, hw, t, height = 52) {
    for (let c = Math.ceil(center - hw); c <= Math.floor(center + hw); c++) {
      breakTile(c, 6, t + (Math.abs(c - center) / Math.max(hw, 1)) * 0.14);
    }
    const cx = X(center);
    for (let c = 0; c < N; c++) {
      for (let r = 0; r < 6; r++) {
        if (weeks[c][r] === null) continue;
        const dx = (LEFT + c * STEP + CELL / 2 - cx) / (hw * STEP + 8);
        const dy = (rowY(r) + CELL / 2 - (G - 10)) / height;
        if (dx * dx + dy * dy + (rnd() - 0.5) * 0.5 < 1) breakTile(c, r, t + Math.sqrt(dx * dx + dy * dy) * 0.12);
      }
    }
  }
  function shockwave(fromCol, cols, t, speed = 0.07) {
    for (const c of cols) {
      const tc = t + Math.abs(c - fromCol) * speed;
      breakTile(c, 6, tc);
      breakTile(c, 5, tc);
      puff(X(c), G - 4, tc, 5, 15, 18 + R(0, 10), 1.6, R(-8, 8), 0.55);
      if (rnd() > 0.4) spark(X(c), G - 6, tc, 2);
    }
  }

  // ----------------------------- actors -----------------------------
  function actor(name, col, face) {
    return { name, face, x: X(col), y: G, t: 0, m: [{ t: 0, v: [X(col), G] }], p: [{ t: 0, frame: 0, face }], vis: [{ t: 0, v: 1 }] };
  }
  const pz = (a, t, frame, face = a.face) => { a.p.push({ t, frame, face }); a.face = face; };
  const at = (a, t) => { if (t > a.t) a.m.push({ t, v: [a.x, a.y] }); a.t = Math.max(a.t, t); };
  const to = (a, t, px, py) => { a.m.push({ t, v: [px, py] }); a.x = px; a.y = py; a.t = t; };
  const arcTo = (a, t, dur, px, py, h, n = 14) => {
    at(a, t);
    const x0 = a.x;
    const y0 = a.y;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      to(a, t + dur * u, x0 + (px - x0) * u, y0 + (py - y0) * u - 4 * h * u * (1 - u));
    }
    return t + dur;
  };
  function posAt(a, t) {
    const m = [...a.m].sort((p, q) => p.t - q.t);
    if (t <= m[0].t) return { x: m[0].v[0], y: m[0].v[1] };
    for (let i = 1; i < m.length; i++) {
      if (t <= m[i].t) {
        const u = (t - m[i - 1].t) / Math.max(1e-6, m[i].t - m[i - 1].t);
        return { x: m[i - 1].v[0] + (m[i].v[0] - m[i - 1].v[0]) * u, y: m[i - 1].v[1] + (m[i].v[1] - m[i - 1].v[1]) * u };
      }
    }
    return { x: m.at(-1).v[0], y: m.at(-1).v[1] };
  }
  function walk(a, col, t, speed = 6, frames = [1, 2]) {
    col = Math.round(col);
    const dir = Math.sign(X(col) - a.x) || a.face;
    let c = colOf(a.x);
    at(a, t);
    let k = 0;
    while (c !== col) {
      pz(a, t, frames[k % 2], dir);
      c += dir;
      t += 1 / speed;
      to(a, t, X(c), G);
      k++;
    }
    return t;
  }
  const hide = (a, t) => a.vis.push({ t, v: 0 });

  const H = actor('courier', 3, 1);
  const B = actor('robot', 49, -1);

  // ----------------------------- projectiles -----------------------------
  function bullet(x0, y0, x1, y1, t, speed, color = th.tracer, len = 7) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const dt = dist / speed;
    const angle = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    fxl.push(`<g opacity="0">${track('opacity', window_([[t, t + dt]]), true)}<g>${track('transform', [{ t, v: [x0, y0] }, { t: t + dt, v: [x1, y1] }])}<rect x="${-len}" y="-0.7" width="${len}" height="1.4" fill="${color}" transform="rotate(${f2(angle)})"/></g></g>`);
    return t + dt;
  }
  function muzzleFlash(px, py, t, color = '#fff3b0') {
    fxl.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="3.2" fill="${color}" opacity="0">${track('opacity', window_([[t, t + 0.06]]), true)}</circle>`);
  }
  function lob(x0, y0, x1, y1, t, dur, h, fill = '#8fb339') {
    const xs = [];
    const ys = [];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      xs.push({ t: t + dur * u, v: x0 + (x1 - x0) * u - 1.5 });
      ys.push({ t: t + dur * u, v: y0 + (y1 - y0) * u - 4 * h * u * (1 - u) - 1.5 });
    }
    fxl.push(`<rect width="3.4" height="3.4" fill="${fill}" stroke="#20261a" stroke-width=".6" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', window_([[t, t + dur]]), true)}</rect>`);
    return t + dur;
  }
  function missile(x0, y0, x1, y1, t, dur, arc) {
    const dir = Math.sign(x1 - x0) || 1;
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const px = x0 + (x1 - x0) * u;
      const py = y0 + (y1 - y0) * u - 4 * arc * u * (1 - u);
      pts.push({ t: t + dur * u, v: [px, py] });
      if (i > 0 && i % 2 === 0) puff(px, py, t + dur * u, 2, 5.5, 6, 0.9, R(-4, 4), 0.5);
    }
    fxl.push(`<g opacity="0">${track('opacity', window_([[t, t + dur]]), true)}<g>${track('transform', pts)}<g transform="scale(${dir} 1)"><rect x="-5" y="-1.6" width="8" height="3.2" fill="#cfd6df" stroke="#20242c" stroke-width=".6"/><rect x="3" y="-1.6" width="2.4" height="3.2" fill="#ff4d4d"/><rect x="-9" y="-1" width="4" height="2" fill="#ffb52e"/></g></g></g>`);
    muzzleFlash(x0, y0, t, '#ffb52e');
    puff(x0, y0, t, 3, 11, 12, 1.2, R(-6, 6), 0.55);
    return t + dur;
  }

  // ----------------------------- enemy bots -----------------------------
  const bots = [];
  function addBot(kind, col, y, dx = 0) {
    const b = { kind, x: X(col) + dx, y, cy: kind === 'drone' ? y : y - 5, dead: null, path: null, ph: rnd() };
    bots.push(b);
    return b;
  }
  function killBot(b, t, px = b.x, py = b.cy) {
    if (b.dead !== null) return;
    b.dead = t;
    explode(px, py, t, b.kind === 'drone' ? 10 : 9);
    const [xs, ys] = ballistic(px, py, R(-60, 60), -R(30, 90), t, 0.9);
    fxl.push(`<rect width="2.6" height="2.6" fill="#ff4040" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', fade(t, t + 0.9))}</rect>`);
    if (b.kind === 'drone') chunk(px, py, t, '#aab4c3', 3, 1.1);
  }
  function bomb(px, py, t, s, { col = null, hw = 0, killR = s * 1.4, boom = true } = {}) {
    if (boom) explode(px, py, t, s, { ring: true });
    shake(t, Math.min(4, s / 11), 0.35 + s / 70);
    if (hw > 0) crater(col, hw, t);
    for (const b of bots) {
      const d = Math.hypot(b.x - px, b.cy - py);
      if (b.dead === null && d < killR) killBot(b, t + 0.06 + d / (killR * 9));
    }
  }
  function sparksOnBoss(t) { spark(B.x - B.face * 6 + R(-4, 4), B.y - R(10, 24), t, 4); }

  // hero fires at something; returns the time the hero is free again
  function shoot(target, t, { up = false, rounds = 1, kill = true } = {}) {
    const face = Math.sign(target.x - H.x) || H.face;
    const frame = up ? 8 : 12;
    const mz = MUZZLE[frame];
    let tt = t;
    pz(H, t, frame, face);
    for (let r = 0; r < rounds; r++) {
      const mx = H.x + face * mz.x;
      const my = H.y + mz.y;
      muzzleFlash(mx, my, tt + 0.05);
      const hit = bullet(mx, my, target.x, target.cy ?? target.y - 14, tt + 0.05, 780);
      if (r === rounds - 1 && kill && target.dead === null) killBot(target, hit);
      else spark(target.x, target.cy ?? target.y - 14, hit, 2);
      if (!up) pz(H, tt + 0.12, 13, face);
      if (!up && r < rounds - 1) pz(H, tt + 0.2, 12, face);
      tt += 0.23;
    }
    pz(H, tt + 0.05, 0, face);
    return tt + 0.05;
  }
  function enemyShot(b, t, aim, speed = 270) {
    const p = posAt(H, t + 0.6);
    const tx = p.x;
    const ty = aim === 'head' ? p.y - 22 : p.y - 5;
    const dx = tx - b.x;
    const dy = ty - b.cy;
    const len = Math.hypot(dx, dy);
    const ex = tx + (dx / len) * 60;
    const ey = Math.min(G - 1, ty + (dy / len) * 60);
    muzzleFlash(b.x, b.cy + 4, t, '#ff8a8a');
    bullet(b.x, b.cy + 4, ex, ey, t, speed, th.enemy, 6);
  }
  function dive(b, t0, dur, targetFn) {
    const hit = targetFn();
    b.path = [{ t: t0, v: [b.x, b.y] }, { t: t0 + dur, v: [hit.x, hit.y] }];
    return b.path;
  }
  function shootDiver(b, t) {
    // hero shoots the incoming drone: kill it where it is at the moment of impact
    const [a, z] = b.path;
    const tHit = t + 0.2;
    const u = Math.min(1, (tHit - a.t) / (z.t - a.t));
    const px = a.v[0] + (z.v[0] - a.v[0]) * u;
    const py = a.v[1] + (z.v[1] - a.v[1]) * u;
    const face = Math.sign(px - H.x) || H.face;
    const mz = MUZZLE[8];
    pz(H, t, 8, face);
    muzzleFlash(H.x + face * mz.x, H.y + mz.y, t + 0.05);
    const hit = bullet(H.x + face * mz.x, H.y + mz.y, px, py, t + 0.05, 800);
    b.path = [a, { t: hit, v: [px, py] }];
    killBot(b, hit, px, py);
    pz(H, t + 0.4, 0, face);
    return t + 0.4;
  }

  // ----------------------------- hero swing (grapple pendulum) -----------------------------
  function swing(a, t, xe, low = G - 12) {
    const dir = Math.sign(xe - a.x);
    const HH = 24;
    const HX = 3 * dir;
    const exit = xe - dir * 20;
    const half = Math.abs(exit - a.x) / 2;
    const handLow = low - HH;
    let handStart = low - 28 - HH;
    let ay = (28 * (handLow + handStart) - half * half) / 56;
    if (ay > 8) {
      ay = 8;
      handStart = ay + Math.sqrt(Math.max(0, (handLow - ay) ** 2 - half * half));
    }
    const radius = handLow - ay;
    const ax = (a.x + exit) / 2 + HX;
    const handY0 = ay + Math.sqrt(Math.max(0, radius * radius - half * half));
    const th0 = Math.atan2(a.x + HX - ax, handY0 - ay);
    const th1 = Math.atan2(exit + HX - ax, handY0 - ay);
    const swingDur = 0.85 + half / 130;
    const zip = 0.35;
    const t1 = t + zip;
    const t2 = t1 + swingDur;
    const feetStart = handY0 + HH;
    const hand = [{ t, v: [a.x + HX, a.y - HH] }];
    pz(a, t, 8, dir);
    at(a, t);
    to(a, t1, a.x, feetStart);
    hand.push({ t: t1, v: [a.x + HX, handY0] });
    pz(a, t1, 9, dir);
    for (let i = 1; i <= 22; i++) {
      const u = i / 22;
      const theta = th0 + (th1 - th0) * (0.6 * u + 0.4 * (1 - Math.cos(Math.PI * u)) / 2);
      const hx = ax + radius * Math.sin(theta);
      const hy = ay + radius * Math.cos(theta);
      to(a, t1 + swingDur * u, hx - HX, hy + HH);
      hand.push({ t: t1 + swingDur * u, v: [hx, hy] });
    }
    pz(a, t1 + swingDur * 0.5, 10, dir);
    pz(a, t2, 11, dir);
    layers.cable.push(`<g opacity="0">${track('opacity', window_([[t, t2]]), true)}<line stroke="${th.cable}" stroke-width="1.4" x1="${f2(ax)}" y1="${f2(ay)}" x2="${f2(a.x)}" y2="${f2(a.y)}">${track('x1', [{ t, v: a.x + HX }, { t: t + 0.1, v: ax }])}${track('y1', [{ t, v: a.y - HH }, { t: t + 0.1, v: ay }])}${track('x2', hand.map(({ t: tt, v }) => ({ t: tt, v: v[0] })))}${track('y2', hand.map(({ t: tt, v }) => ({ t: tt, v: v[1] })))}</line><circle cx="${f2(ax)}" cy="${f2(ay)}" r="2" fill="${th.cable}">${track('opacity', [{ t: 0, v: 0 }, { t: t + 0.1, v: 0 }, { t: t + 0.11, v: 1 }])}</circle></g>`);
    const land = arcTo(a, t2, 0.45, xe, G, 12);
    pz(a, land, 6, dir);
    return land;
  }

  // ===========================================================================================
  // CHOREOGRAPHY
  // ===========================================================================================
  const perchCol = target => {
    let best = null;
    for (let c = 0; c < N; c++) {
      const top = weeks[c].findIndex((level, r) => r < 5 && level > 0);
      if (top >= 0 && (best === null || Math.abs(c - target) < Math.abs(best.c - target))) best = { c, top };
    }
    return best && Math.abs(best.c - target) <= 3 ? best : null;
  };
  const perch = (target) => {
    const p = perchCol(target);
    return p ? addBot('bot', p.c, rowY(p.top)) : addBot('bot', Math.round(target), G);
  };

  // enemy roster, spread over the whole street and the sky above it
  const bg = (c, dx = 0) => addBot('bot', Sc(c), G, dx);
  const bd = (c, y) => addBot('drone', Sc(c), y);
  const g1 = bg(8);
  const g2 = bg(11);
  const d1 = bd(13, 56);
  const pA = perch(S(15));
  const d2 = bd(17, 42);
  const cA = [bg(19), bg(21), bg(23)];
  const d3 = bd(29, 52);
  const pB = perch(S(33));
  const g3 = bg(35);
  const d4 = bd(36, 40);
  const cB = [bg(38), bg(40), bg(42)];
  const gR = bg(46);
  const d5 = bd(41, 36);
  const d6 = bd(44, 62);
  const gS = bg(51);
  // a busier week brings a bigger wave: extra walkers join the clusters, extra drones circle mid-street
  const crowd = [[20, -5], [41, 5], [22, 5], [39, -5]].slice(0, lay.extraGround).map(([c, dx]) => bg(c, dx));
  const swarm = Array.from({ length: lay.extraDrone }, () => addBot('drone', Math.round(S(R(22, 34))), R(30, 64)));
  void crowd;
  // hold the heavy hitter's neighbours steady
  let t;

  // --- boss: restless while the hero closes in
  pz(B, 0.9, 12, -1);
  pz(B, 1.7, 0, -1);

  // --- ACT 1: run-and-gun through the left half
  t = walk(H, Sc(5), 2.0);
  t = shoot(g1, t + 0.05);
  t = walk(H, Sc(8), t + 0.3);
  t = shoot(g2, t + 0.05);
  t = walk(H, Sc(10), t + 0.3);
  const d1T = shoot(d1, t + 0.05, { up: true, rounds: 2 });
  enemyShot(d2, d1T + 0.3, 'head');
  pz(H, d1T + 0.65, 3, 1); // duck under the bolt
  pz(H, d1T + 1.3, 0, 1);
  t = shoot(d2, d1T + 1.35, { up: true, rounds: 2 });
  t = walk(H, Sc(13), t + 0.3);
  t = shoot(pA, t + 0.05, { up: pA.y < G - 12 });
  t = walk(H, Sc(15), t + 0.3);

  // --- ACT 2: grenade the first cluster, then swing over the crater
  pz(H, t + 0.2, 5, 1);
  const gx = X(S(21));
  const g1Land = lob(H.x + 8, H.y - 24, gx, G - 4, t + 0.35, 0.7, 42);
  pz(H, t + 0.7, 0, 1);
  bomb(gx, G - 8, g1Land, 24, { col: S(21.5), hw: Math.max(1.4, 3.4 * lay.k), killR: 46 });
  for (const b of cA) if (b.dead !== null) puff(b.x, G - 6, b.dead + 0.3, 6, 18, 30, 2.4, R(-10, 10), 0.55);
  pz(H, g1Land - 0.02, 7, 1);
  at(H, g1Land - 0.02);
  arcTo(H, g1Land, 0.35, H.x - 12, G, 10);
  pz(H, g1Land + 0.4, 0, 1);
  t = swing(H, g1Land + 1.4, X(S(26)));
  pz(H, t + 0.2, 0, 1);

  // --- ACT 3: sky drones and a kamikaze, then the second cluster
  const dv = dive(d3, t + 0.2, 1.1, () => ({ x: H.x + 12, y: H.y - 18 }));
  t = shootDiver(d3, t + 0.55);
  t = shoot(pB, t + 0.1, { up: pB.y < G - 12 });
  t = walk(H, Sc(28), t + 0.2);
  t = shoot(g3, t + 0.05);
  enemyShot(d4, t + 0.2, 'feet', 230);
  const hop = arcTo(H, t + 0.62, 0.7, H.x, G, 34);
  pz(H, t + 0.62, 4, 1);
  pz(H, t + 0.85, 11, 1);
  pz(H, hop - 0.12, 6, 1);
  pz(H, hop + 0.2, 0, 1);
  t = shoot(d4, hop + 0.25, { up: true, rounds: 2 });
  for (const d of swarm) t = shoot(d, t + 0.15, { up: true });
  t = walk(H, Sc(30), t + 0.3);
  pz(H, t + 0.2, 5, 1);
  const g2x = X(S(40));
  const g2Land = lob(H.x + 8, H.y - 24, g2x, G - 4, t + 0.35, 0.85, 52);
  pz(H, t + 0.8, 0, 1);
  bomb(g2x, G - 8, g2Land, 28, { col: S(40), hw: Math.max(1.4, 3.1 * lay.k), killR: 52 });
  for (const b of cB) if (b.dead !== null) puff(b.x, G - 6, b.dead + 0.3, 6, 18, 30, 2.4, R(-10, 10), 0.55);
  // the chain reaction reaches the guard on the far side
  killBot(gR, g2Land + 0.35);
  breakTile(colOf(gR.x), 6, g2Land + 0.35);
  breakTile(colOf(gR.x) + 1, 6, g2Land + 0.4);
  explode(gR.x, G - 8, g2Land + 0.55, 14);
  pz(H, g2Land - 0.02, 7, 1);
  arcTo(H, g2Land, 0.3, H.x - 8, G, 8);
  pz(H, g2Land + 0.4, 0, 1);

  // --- ACT 4: the boss wakes, leaps the crater; the hero swings underneath and they swap sides
  pz(B, g2Land + 0.2, 15, -1);
  pz(B, g2Land + 0.8, 12, -1);
  shake(g2Land + 0.9, 1.2, 0.6);
  const bossReady = g2Land + 1.9;
  pz(B, bossReady, 3, -1);
  const leapT = bossReady + 0.35;
  pz(B, leapT, 4, -1);
  at(B, bossReady);
  const landT1 = arcTo(B, leapT, 1.25, X(S(33)), G, 78);
  pz(B, leapT + 0.55, 5, -1);
  pz(B, landT1 - 0.15, 6, -1);
  const swing2Start = leapT - 0.15;
  const swing2End = swing(H, swing2Start, X(S(44)));
  // heavy landing
  pz(B, landT1, 13, -1);
  shake(landT1, 3.5, 0.6);
  explode(X(S(33)), G - 2, landT1, 16, { ring: true });
  for (const c of new Set([31, 32, 34, 35].map(Sc))) {
    if (c === Sc(33)) continue;
    breakTile(c, 6, landT1 + Math.abs(c - Sc(33)) * 0.05);
  }
  puff(X(S(33)), G - 4, landT1, 8, 26, 20, 2.0, 12, 0.5);
  puff(X(S(33)), G - 4, landT1, 8, 26, 20, 2.0, -12, 0.5);
  pz(B, landT1 + 0.45, 0, 1);
  pz(H, swing2End + 0.25, 0, -1);

  // --- ACT 5: gunfire on the boss, missile volley, hero swings back over his head
  t = swing2End + 0.5;
  for (let i = 0; i < 3; i++) {
    const face = -1;
    const mz = MUZZLE[12];
    pz(H, t, 12, face);
    muzzleFlash(H.x + face * mz.x, H.y + mz.y, t + 0.05);
    const hit = bullet(H.x + face * mz.x, H.y + mz.y, B.x, B.y - 14, t + 0.05, 800);
    sparksOnBoss(hit);
    pz(H, t + 0.12, 13, face);
    pz(H, t + 0.2, 12, face);
    t += 0.27;
  }
  pz(H, t, 0, -1);
  const volleyT = t + 0.15;
  pz(B, volleyT, 12, 1);
  const shoulder = [B.x + 4, B.y - 30];
  const targets = [44, 47, 42].map(S);
  const missileLands = targets.map((c, i) => missile(shoulder[0], shoulder[1], X(c), G - 4, volleyT + 0.35 + i * 0.25, 0.95, 80));
  // hero leaves the island the moment the missiles go up, swinging over the boss
  const swing3End = swing(H, volleyT + 0.45, X(S(28)), G - 64);
  const craterCols = [44.5, 47.5, 42.5];
  missileLands.forEach((landT, i) => {
    const c = targets[i];
    bomb(X(c), G - 8, landT, 22, { col: c + 0.5, hw: Math.max(1, 1.7 * lay.k), killR: 40 });
    if (i === 0) pz(B, landT + 0.3, 0, 1);
  });
  void craterCols;
  pz(H, swing3End + 0.25, 0, 1);
  pz(B, swing3End, 0, -1);

  // --- ACT 6: ground slam, hero hops the shockwave
  const slamT = swing3End + 0.55;
  pz(B, slamT, 12, -1);
  pz(B, slamT + 0.45, 13, -1);
  shake(slamT + 0.45, 3, 0.7);
  shockwave(Sc(33), [...new Set([27, 28, 29, 30].map(Sc))].filter(c => c !== Sc(33)), slamT + 0.45);
  explode(X(S(33)) - 14, G - 2, slamT + 0.45, 12, { ring: true });
  const hopStart = slamT + 0.5;
  pz(H, hopStart, 4, 1);
  arcTo(H, hopStart, 0.8, X(S(26)), G, 40);
  pz(H, hopStart + 0.3, 11, 1);
  pz(H, hopStart + 0.65, 6, 1);
  pz(H, hopStart + 1.0, 0, 1);
  pz(B, slamT + 1.5, 14, -1);
  pz(B, slamT + 2.1, 0, -1);

  // --- ACT 7: the last drones dive, smoke grenade cover, boss missiles the island
  t = slamT + 1.6;
  dive(d5, t, 1.25, () => ({ x: H.x + 14, y: H.y - 20 }));
  t = shootDiver(d5, t + 0.75);
  dive(d6, t + 0.1, 1.2, () => ({ x: H.x + 12, y: H.y - 14 }));
  t = shootDiver(d6, t + 0.8);
  // sniper shot at the lone guard on the far edge
  t = shoot(gS, t + 0.2, { rounds: 1 });
  // smoke grenade for cover
  pz(H, t + 0.1, 5, 1);
  const smokeX = X(S(27.5));
  const smokeLand = lob(H.x + 8, H.y - 24, smokeX, G - 3, t + 0.25, 0.45, 20, '#9aa4b0');
  pz(H, t + 0.55, 0, 1);
  for (let i = 0; i < 11; i++) {
    puff(smokeX + R(-18, 18), G - 6 - R(0, 18), smokeLand + i * 0.1, 8, R(20, 30), R(6, 22), 5.2, R(-8, 8), 0.52);
  }
  // boss lobs a second salvo at the island while the hero escapes left across the first crater
  const volley2 = smokeLand + 0.5;
  pz(B, volley2, 12, -1);
  const sh2 = [B.x - 4, B.y - 30];
  const targets2 = [26, 28, 25].map(S);
  const land2 = targets2.map((c, i) => missile(sh2[0], sh2[1], X(c), G - 4, volley2 + 0.3 + i * 0.22, 0.85, 70));
  const swing4End = swing(H, volley2 + 0.2, X(S(11)), G - 70);
  land2.forEach((landT, i) => bomb(X(targets2[i]), G - 8, landT, 22, { col: targets2[i], hw: Math.max(1, 1.2 * lay.k), killR: 36 }));
  pz(B, land2[2] + 0.3, 0, -1);
  pz(H, swing4End + 0.25, 0, 1);

  // --- ACT 8: the final stand in the left half
  const leap2 = swing4End + 0.3;
  pz(B, leap2, 3, -1);
  pz(B, leap2 + 0.35, 4, -1);
  at(B, leap2);
  const land3 = arcTo(B, leap2 + 0.35, 1.5, X(S(17)), G, 92);
  pz(B, leap2 + 1.0, 5, -1);
  pz(B, land3 - 0.15, 6, -1);
  pz(B, land3, 13, -1);
  shake(land3, 3, 0.5);
  explode(X(S(17)), G - 2, land3, 16, { ring: true });
  puff(X(S(17)), G - 4, land3, 8, 26, 20, 2.0, 12, 0.5);
  puff(X(S(17)), G - 4, land3, 8, 26, 20, 2.0, -12, 0.5);
  pz(B, land3 + 0.5, 0, -1);

  t = land3 + 0.4;
  t = walk(H, Sc(9), t);
  for (let i = 0; i < 2; i++) { // rapid fire, boss reels
    const mz = MUZZLE[12];
    pz(H, t, 12, 1);
    muzzleFlash(H.x + mz.x, H.y + mz.y, t + 0.05);
    const hit = bullet(H.x + mz.x, H.y + mz.y, B.x, B.y - 14, t + 0.05, 800);
    sparksOnBoss(hit);
    pz(H, t + 0.12, 13, 1);
    t += 0.25;
  }
  pz(H, t, 5, 1); // grenade 3
  const gren3 = lob(H.x + 8, H.y - 24, B.x - 4, G - 10, t + 0.15, 0.55, 30);
  pz(H, t + 0.5, 0, 1);
  explode(B.x - 4, G - 12, gren3, 20, { ring: true });
  shake(gren3, 2.5, 0.5);
  pz(B, gren3, 15, -1);
  pz(H, gren3, 7, 1);
  arcTo(H, gren3, 0.3, X(S(8)), G, 8);
  pz(H, gren3 + 0.4, 0, 1);
  pz(B, gren3 + 0.8, 1, -1);
  const bStep = walk(B, Sc(15), gren3 + 0.8, 3);
  t = gren3 + 0.9;
  t = walk(H, Sc(6), t);
  pz(H, t + 0.1, 5, 1); // grenade 4
  const gren4 = lob(H.x + 8, H.y - 24, B.x - 2, G - 12, t + 0.25, 0.7, 36);
  pz(H, t + 0.6, 0, 1);
  explode(B.x - 2, G - 12, gren4, 22, { ring: true });
  shake(gren4, 3, 0.5);
  pz(B, gren4, 15, -1);
  pz(B, gren4 + 0.6, 12, -1);
  pz(H, gren4, 7, 1);
  arcTo(H, gren4, 0.3, X(S(5)), G, 8);
  pz(H, gren4 + 0.4, 0, 1);
  void bStep;

  // finish: the boss buckles and goes up in a chain of blasts
  const fin = gren4 + 0.9;
  pz(H, fin - 0.2, 5, 1);
  const gren5 = lob(H.x + 8, H.y - 24, B.x - 2, G - 14, fin, 0.65, 38);
  pz(H, fin + 0.5, 0, 1);
  pz(B, gren5, 14, -1);
  explode(B.x - 2, G - 14, gren5, 26, { ring: true });
  shake(gren5, 3.5, 0.5);
  pz(B, gren5 + 0.5, 13, -1);
  const inner = [[-6, -8], [5, -18], [-4, -26], [7, -10], [0, -20]];
  inner.forEach(([dx, dy], i) => {
    const bt = gren5 + 0.55 + i * 0.2;
    explode(B.x + dx, B.y + dy, bt, 12 + i * 2);
    shake(bt, 1.5, 0.25);
    spark(B.x + dx, B.y + dy, bt, 5);
  });
  const doom = gren5 + 0.55 + inner.length * 0.2 + 0.15;
  explode(B.x, B.y - 14, doom, 44, { ring: true });
  explode(B.x - 10, B.y - 8, doom + 0.08, 30, { ring: true });
  explode(B.x + 10, B.y - 20, doom + 0.16, 32, { ring: true });
  shake(doom, 5, 1.0);
  hide(B, doom + 0.05);
  const bossCol = colOf(B.x);
  crater(bossCol, Math.max(2, 4.5 * lay.k), doom + 0.06, 60);
  const scrap = ['#3c3f48', '#555a66', '#725b54', '#2f313e', '#a88869', '#6b7480'];
  for (let i = 0; i < 18; i++) {
    const [xs, ys] = ballistic(B.x + R(-8, 8), B.y - R(6, 28), R(-110, 110), -R(60, 190), doom, 1.5, 300, 7);
    const sz = 3 + rnd() * 4;
    fxl.push(`<rect width="${f2(sz)}" height="${f2(sz)}" fill="${scrap[i % scrap.length]}" stroke="${th.edge}" stroke-width=".5" opacity="0">${track('x', xs)}${track('y', ys)}${track('opacity', fade(doom, doom + 1.5))}</rect>`);
  }
  for (let i = 0; i < 6; i++) puff(B.x + R(-16, 16), B.y - R(4, 24), doom + 0.1 + i * 0.12, 12, R(28, 40), R(30, 55), 4.8, R(-16, 16), 0.58);
  // blast wave tosses the hero back
  pz(H, doom, 7, 1);
  arcTo(H, doom, 0.5, X(S(2)), G, 30);
  pz(H, doom + 0.25, 6, 1);
  pz(H, doom + 0.6, 3, 1);
  pz(H, doom + 0.9, 0, 1);
  // victory: arm up, three shots at the sky
  t = doom + 1.5;
  for (let i = 0; i < 3; i++) {
    const mz = MUZZLE[8];
    pz(H, t, 8, 1);
    muzzleFlash(H.x + mz.x, H.y + mz.y, t + 0.05);
    bullet(H.x + mz.x, H.y + mz.y, H.x + mz.x + 18 + i * 6, -10, t + 0.05, 700);
    t += 0.5;
  }
  pz(H, t, 0, 1);
  // snap back to the opening stance on the home tile
  const home = walk(H, Sc(3), Math.max(t + 0.2, doom + 3.2));
  pz(H, home, 0, 1);

  // --- reset: tiles rebuild in a sweep, bots reboot, the boss reassembles
  const restoreAt = c => REBUILD + (c / (N - 1)) * 3;
  bots.forEach((b, i) => {
    const t0 = REBUILD + 1.4 + (i / bots.length) * 2.4;
    b.vis = [{ t: 0, v: 1 }];
    if (b.dead !== null) b.vis.push({ t: b.dead, v: 0 });
    if (b.dead !== null) for (let k = 0; k < 5; k++) b.vis.push({ t: t0 + k * 0.1, v: k % 2 ? 0 : 1 });
    b.respawn = t0;
  });
  // the boss is gone after the final blast and reassembles at home right before the loop restarts
  B.m.push({ t: doom + 0.04, v: [B.x, B.y] }, { t: doom + 0.1, v: [X(S(49)), G] });
  B.p.push({ t: REBUILD + 4.3, frame: 0, face: -1 });
  B.vis = [{ t: 0, v: 1 }, { t: doom + 0.05, v: 0 }];
  for (let i = 0; i < 5; i++) B.vis.push({ t: REBUILD + 4.4 + i * 0.1, v: i % 2 ? 0 : 1 });
  B.vis.push({ t: REBUILD + 4.9, v: 1 });

  // ----------------------------- render -----------------------------
  for (let c = 0; c < N; c++) {
    for (let r = 0; r < 7; r++) {
      const level = weeks[c][r];
      if (level === null) continue;
      const pos = `x="${LEFT + c * STEP}" y="${rowY(r)}" width="${CELL}" height="${CELL}" rx="2"`;
      const broken = holes.get(c * 8 + r);
      if (broken === undefined) {
        layers.cells.push(`<rect ${pos} fill="${th.levels[level]}"/>`);
        continue;
      }
      const back = restoreAt(c);
      layers.cells.push(`<rect ${pos} fill="${th.levels[level]}">${track('opacity', [{ t: 0, v: 1 }, { t: broken, v: 0 }, { t: back, v: 1 }], true)}</rect>`);
      layers.embers.push(`<rect ${pos} fill="#ff7a1a" opacity="0">${track('opacity', [{ t: 0, v: 0 }, { t: broken, v: 0 }, { t: broken + 0.02, v: 0.7 }, { t: broken + 1.5, v: 0 }])}</rect>`);
      // a scorch ring flashes as the tile snaps back
      layers.embers.push(`<rect ${pos} fill="${th.levels[Math.max(level, 3)]}" opacity="0">${track('opacity', [{ t: 0, v: 0 }, { t: back, v: 0 }, { t: back + 0.01, v: 0.6 }, { t: back + 0.5, v: 0 }])}</rect>`);
    }
  }

  for (const b of bots) {
    const sprite = b.kind === 'drone'
      ? `<use href="#drone-0"><animate attributeName="href" dur="0.3s" repeatCount="indefinite" calcMode="discrete" values="#drone-0;#drone-1"/></use>`
      : `<use href="#bot-0"><animate attributeName="href" dur="0.6s" repeatCount="indefinite" calcMode="discrete" values="#bot-0;#bot-1"/></use>`;
    const idle = b.kind === 'drone'
      ? `<animateTransform attributeName="transform" type="translate" dur="1.4s" begin="${-b.ph * 1.4}s" repeatCount="indefinite" values="0 -3;0 3;0 -3"/>`
      : `<animateTransform attributeName="transform" type="translate" dur="2.6s" begin="${-b.ph * 2.6}s" repeatCount="indefinite" values="-3 0;3 0;-3 0"/>`;
    const motion = b.path
      ? track('transform', [{ t: 0, v: [b.x, b.y] }, ...b.path])
      : '';
    const vis = track('opacity', b.vis, true);
    layers.bots.push(`<g opacity="1" transform="translate(${f2(b.x)} ${f2(b.y)})">${vis}${motion}<g>${idle}${sprite}</g></g>`);
  }

  function fighter(model) {
    const variants = new Map(model.p.map(({ frame, face }) => [`${frame}:${face}`, { frame, face }]));
    const poses = [...variants.values()].map(({ frame, face }) => {
      const sorted = [...model.p].sort((a, b) => a.t - b.t);
      const points = [];
      let last = null;
      for (const { t: pt, frame: cf, face: cd } of sorted) {
        const v = Number(cf === frame && cd === face);
        if (v !== last) points.push({ t: pt, v });
        last = v;
      }
      if (!points.length) points.push({ t: 0, v: 0 });
      return `<g opacity="${points[0].v}">${track('opacity', points, true)}<use href="#${model.name}-${frame}" transform="scale(${face} 1)"/></g>`;
    }).join('');
    const motions = [...model.m].sort((a, b) => a.t - b.t);
    const vis = [...model.vis].sort((a, b) => a.t - b.t);
    return `<g id="${model.name}" opacity="1">${track('opacity', vis, true)}<g transform="translate(${motions[0].v.map(f2).join(' ')})">${track('transform', motions)}${poses}</g></g>`;
  }
  layers.actors.push(fighter(B), fighter(H));

  // validation: nobody should be standing on a tile that has been blown away
  for (const [key, t0] of holes) {
    const c = Math.floor(key / 8);
    if (key % 8 !== 6) continue;
    const back = restoreAt(c);
    for (const a of [H, B]) {
      for (let s = t0; s < Math.min(back, DUR); s += 0.05) {
        const p = posAt(a, s);
        const hidden = a.vis.filter(v => v.t <= s).at(-1)?.v === 0;
        if (!hidden && Math.abs(p.x - X(c)) < 6 && Math.abs(p.y - G) < 1.5) {
          warnings.push(`${a.name} stands on blown tile col ${c} at t=${s.toFixed(2)} (tile breaks ${t0.toFixed(2)})`);
          break;
        }
      }
    }
  }
  for (const b of bots) {
    if (b.dead === null) warnings.push(`a ${b.kind} at col ${colOf(b.x)} survives`);
    const c = colOf(b.x);
    const t0 = holes.get(c * 8 + 6);
    if (b.kind === 'bot' && b.y === G && t0 !== undefined && (b.dead === null || b.dead > t0 + 0.2)) {
      warnings.push(`bot at col ${c} outlives its tile (tile ${t0.toFixed(2)}, bot ${b.dead})`);
    }
  }
  if (H.t > DUR - 0.5) warnings.push('hero choreography runs past the loop');

  shakes.sort((a, b) => a.t - b.t);
  const world = `<g>${shakes.length ? track('transform', [{ t: 0, v: [0, 0] }, ...shakes, { t: DUR, v: [0, 0] }]) : ''}
${layers.cells.join('\n')}
${layers.embers.join('\n')}
${layers.bots.join('\n')}
<g shape-rendering="crispEdges">${layers.actors.join('')}</g>
${layers.cable.join('')}
${layers.fx.join('\n')}
${layers.smoke.join('\n')}
</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BOTTOM}" viewBox="0 0 ${width} ${BOTTOM}">
<title>Rooftop courier vs. salvage robot</title>
<desc>A pixel-art firefight with grenades, craters and enemy bots across the public GitHub contribution calendar through ${date}.</desc>
<defs>${spriteDefinitions()}</defs>
<rect width="${width}" height="${BOTTOM}" fill="${th.background}"/>
${lay.mirror ? `<g transform="translate(${width} 0) scale(-1 1)">${world}</g>` : world}
</svg>
`;
  return { svg, warnings };
}

// ---------------------------------------------------------------------------------------------
// Each day gets its own fight: the date seeds which side the hero starts on, how far apart the
// fighters begin, and the debris. Recent activity sets the size of the enemy wave. A layout that
// would leave anyone standing on a blown-up tile is rejected and the next one is tried.
// ---------------------------------------------------------------------------------------------
const hashString = text => [...text].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
const IDENTITY = { mirror: false, h0: 3, b0: 49, k: 1, seed: 20260101, extraGround: 0, extraDrone: 0 };

function recentActivity({ weeks }, days = 14) {
  const levels = weeks.flat().filter(level => level !== null);
  return levels.slice(-days).reduce((sum, level) => sum + level, 0);
}

function makeLayout(calendar, attempt) {
  const N = calendar.weeks.length;
  const base = hashString(calendar.date);
  let state = (base + attempt * 7919) >>> 0;
  const rand = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let z = Math.imul(state ^ (state >>> 15), 1 | state);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const h0 = 2 + Math.floor(rand() * 8);
  const b0 = N - 9 + Math.floor(rand() * 6);
  const activity = recentActivity(calendar);
  return {
    mirror: rand() > 0.5,
    h0,
    b0,
    k: (b0 - h0) / 46,
    seed: (base + attempt * 131) | 0,
    extraGround: Math.min(4, Math.floor(activity / 5)),
    extraDrone: Math.min(4, Math.floor(activity / 4)),
  };
}

function chooseLayout(calendar, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const lay = makeLayout(calendar, attempt);
    const { warnings } = scene(calendar, themes.dark, lay);
    if (!warnings.length) return { lay, attempt };
  }
  return { lay: IDENTITY, attempt: -1 };
}

async function main() {
  const calendar = await fetchCalendar();
  const dist = path.join(__dirname, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const { lay, attempt } = chooseLayout(calendar);
  for (const [name, theme] of Object.entries(themes)) {
    const { svg, warnings } = scene(calendar, theme, lay);
    for (const w of warnings) console.warn(`warning: ${w}`);
    fs.writeFileSync(path.join(dist, `contribution-fight-${name}.svg`), svg);
  }
  console.log(`Rendered both themes for ${user}'s public contribution calendar through ${calendar.date}`);
  console.log(`Layout: ${JSON.stringify(lay)} (attempt ${attempt})`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Contribution animation update failed: ${error.message}`);
    process.exitCode = 1;
  });
} else {
  module.exports = { scene, themes, DUR, BOTTOM, makeLayout, chooseLayout, IDENTITY };
}
