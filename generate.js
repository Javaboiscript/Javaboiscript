const fs = require('node:fs');
const path = require('node:path');

const DAY = 86400000;
const user = process.env.GH_USER || 'Javaboiscript';
const WIDTH = 960;
const HEIGHT = 256;
const FLOOR = 224;
const STEP = 16;
const BLOCK_Y = 96;
const ROBOT_HEIGHT = 42;
const PAINT_START = 9;
const PAINT_END = 11.6;

const themes = {
  dark: {
    background: '#0d1117', levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
    sky: ['#162056', '#344aa2', '#688efa'],
  },
  light: {
    background: '#ffffff', levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
    sky: ['#477ef2', '#679ffe', '#a1dcff'],
  },
};

const pipes = [
  { x: 112, height: 64 },
  { x: 480, height: 128 },
  { x: 848, height: 64 },
];
const ledges = [208, 592];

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

const f2 = value => Number(value.toFixed(2));

function track(attribute, points, discrete = false, type = 'translate') {
  const tag = attribute === 'transform'
    ? `animateTransform attributeName="transform" type="${type}"`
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
const visibility = (windows) => {
  const points = [{ t: 0, v: 0 }];
  for (const [a, b] of windows) points.push({ t: a, v: 1 }, { t: b, v: 0 });
  return points;
};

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

// Sprite frames share the helmet, with different scarf, arm and boot poses.
const palette = {
  K: '#171632', W: '#fffbea', L: '#bad3ed', S: '#6873a5', V: '#18305a',
  A: '#58f8ff', Y: '#ffe464', O: '#ff982b', R: '#f34437', D: '#9c2140',
};

function robotArt() {
  const head = [
    '......KKKKKKK.....',
    '....KKWWWWWWWKK...',
    '...KWWWWWWWWWWWK..',
    '..KWWWWWWWLLLLLLK.',
    '..KWWWLLKKKKKKKKK.',
    '..KWLLLKSVVVVVVVSK',
    '..KLLLKKVVVAAVVAAK',
    '..KLLKYKVVVAAVVAAK',
    '..KSLSOKVVVAAVVAAK',
    '...KSSSKKVVVVVVVK.',
    '....KKLLLKKKKKKK..',
    '.....KKKKKKKKK....',
  ];
  const poses = {
    stride: [
      'KKK.KRRRRRRRRRK...', 'KORKKRDDDDDDKK.KK.', '.KDDKKSSWWWWK.KWYK',
      '..KKKWLKLWOOKKLLOK', '....KLLKLLLLKKKKK.', '.KKKKKKSSSSSSK.KK.',
      'KYYOKSSKKKKKSSKYOK', 'KOOOKKK.....KOOOOK', '.KKK.........KKKK.',
    ],
    step: [
      '....KRRRRRRRRRK...', '.KKKKRDDDDDDKK....', 'KRRDKKSSWWWWKK....',
      '.KKKKSLLKLWOKLK...', '.....KWWKLLLKSK...', '....KKLLKSSSSK....',
      '...KYYKKKSSSK.....', '...KOOK.KYYYOK....', '....KK..KKKKKK....',
    ],
    leap: [
      'KRRKKRRRRRRRRRK.KK', '.KDDKRDDDDDDKK.KWK', '..KKKKSSWWWWKKKWLK',
      '...KWYKLLWOOKSSKK.', '..KLLLKLLLLLKKK...', '...KKKKSSSSSSKKKK.',
      '...KYOSSKKKKSSYYOK', '...KOOKK....KOOOOK', '....KK.......KKKK.',
    ],
  };
  return Object.entries(poses).map(([pose, rows]) =>
    `<g id="${pose}" transform="scale(2)">${runsToPaths([...head, ...rows], -10, ch => palette[ch])}</g>`
  ).join('\n');
}

function definitions() {
  return `<defs>
${robotArt()}
<g id="brick">
  <path fill="#472133" d="M0 0h32v32H0z"/>
  <path fill="#a44627" d="M2 2h28v12H2zM0 16h14v14H0zM16 16h16v14H16z"/>
  <path fill="#d76b34" d="M2 2h26v10H2zM0 16h12v10H0zM16 16h14v10H16z"/>
  <path fill="#ffad60" d="M2 2h26v2H4v6H2zM0 16h12v2H0zM16 16h14v2H18v6h-2z"/>
  <path fill="#8e3626" d="M22 8h4v2h-4zM20 10h2v2h-2zM6 22h4v2H6zM24 24h2v2h-2z"/>
  <path fill="#70302c" d="M28 4h2v10H4v-2h24zM12 18h2v12H0v-2h12zM30 18h2v12H18v-2h12z"/>
</g>
<g id="spent">
  <path fill="#412035" d="M2 0h28v2h2v28h-2v2H2v-2H0V2h2z"/>
  <path fill="#75352d" d="M2 2h28v28H2z"/>
  <path fill="#a95231" d="M2 2h26v24H2z"/>
  <path fill="#e08346" d="M2 2h26v2H4v20H2z"/>
  <path fill="#542534" d="M6 6h4v4H6zM22 6h4v4h-4zM6 20h4v4H6zM22 20h4v4h-4z"/>
</g>
<g id="gold">
  <path fill="#572336" d="M2 0h28v2h2v28h-2v2H2v-2H0V2h2z"/>
  <path fill="#d76512" d="M2 2h28v28H2z"/>
  <path fill="#ffc21c" d="M2 2h26v24H2z"/>
  <path fill="#ffed6a" d="M2 2h26v4H6v18H2z"/>
  <path fill="#fff9cb" d="M2 2h12v2H4v8H2z"/>
  <path fill="#993f1e" d="M6 6h2v2H6zM24 6h2v2h-2zM6 22h2v2H6zM24 22h2v2h-2zM14 6h6v2h2v2h2v10h-2v2h-2v2h-8v-2h-2v-2H8V10h2V8h4z"/>
  <path fill="#fff491" d="M14 8h4v2h2v10h-2v2h-4v-2h-2V10h2z"/>
  <path fill="#f9980a" d="M16 10h2v10h-2z"/>
</g>
<g id="coin">
  <path fill="#82321b" d="M-6 -14H6v2h4v4h2V8h-2v4H6v2H-6v-2h-4V8h-2V-8h2v-4h4z"/>
  <path fill="#ffb307" d="M-6 -12H6v2h2v4h2V6H8v4H4v2H-6v-2h-2v-4h-2V-6h2v-4h2z"/>
  <path fill="#fff669" d="M-6 -10H4v2h-8v2h-2V6h-2V-6h2zM6 -6h2V6H6v4H0V8h4V6h2z"/>
  <path fill="#c35b04" d="M-2 -6h4V6h-4z"/>
  <path fill="#fff" d="M-6 -10h4v4h-4zM-2 -6h2V4h-2z"/>
</g>
<path id="shine" fill="#fff9ab" d="M-1 -7h2v4h2v2h4v2H3v2H1v4h-2V3h-2V1h-4v-2h4v-2h2z"/>
</defs>`;
}

function pipeArt({ x, height }) {
  const bottom = height - 4;
  return `<g transform="translate(${x - 32} ${FLOOR - height}) scale(0.8 1)">
  <rect x="6" width="68" height="${height}" fill="#102836"/>
  <rect x="10" width="60" height="${bottom}" fill="#14703f"/>
  <rect x="14" width="46" height="${bottom}" fill="#39bc39"/>
  <rect x="18" width="12" height="${bottom}" fill="#8ae839"/>
  <rect x="20" width="4" height="${bottom}" fill="#c7ff76"/>
  <rect x="34" width="4" height="${bottom}" fill="#7ce634"/>
  <rect x="54" width="4" height="${bottom}" fill="#209539"/>
  <rect x="66" width="4" height="${bottom}" fill="#174c37"/>
  <path fill="#102836" d="M2 0h76v2h2v24h-2v2H2v-2H0V2h2z"/>
  <path fill="#126337" d="M4 4h72v20H4zM10 28h60v4H10z"/>
  <path fill="#48cd33" d="M4 4h58v16H4zM66 4h4v16h-4z"/>
  <path fill="#a1ef43" d="M10 4h14v16H10zM28 4h4v16h-4zM4 4h70v2H4z"/>
  <path fill="#e1ff9b" d="M14 4h4v16h-4zM6 4h24v2H6z"/>
  <path fill="#208c33" d="M54 6h6v14h-6zM6 20h52v2H6z"/>
</g>`;
}

// All positions use the robot's feet. Reuse the instant of contact for the
// head, the block recoil, the coin launch and the final change to brown.
function planRun() {
  let x = -24;
  let time = PAINT_END + 0.35;
  const motion = [{ t: time, v: [x, FLOOR] }];
  const poses = { stride: [], step: [], leap: [] };
  const hits = new Map();

  function poseFor(pose, duration) {
    poses[pose].push([time, time + duration]);
    time += duration;
  }

  function runTo(target, y = FLOOR) {
    const steps = Math.max(1, Math.round((target - x) / 17));
    const duration = (target - x) / 175 / steps;
    const start = x;
    for (let i = 1; i <= steps; i++) {
      poseFor(i % 2 ? 'stride' : 'step', duration);
      x = start + (target - start) * i / steps;
      motion.push({ t: time, v: [x, y] });
    }
  }

  function jump(target, landing, peak) {
    const takeoff = motion.at(-1).v[1];
    const rise = Math.sqrt(takeoff - peak);
    const fall = Math.sqrt(landing - peak);
    const duration = (rise + fall) / 27;
    for (let i = 1; i <= 20; i++) {
      const fraction = i / 20;
      const y = peak + (rise - (rise + fall) * fraction) ** 2;
      motion.push({ t: time + duration * fraction, v: [x + (target - x) * fraction, y] });
    }
    poseFor('leap', duration);
    x = target;
  }

  pipes.forEach((pipe, index) => {
    const top = FLOOR - pipe.height;
    runTo(pipe.x - (index === 0 ? 80 : 96));
    jump(pipe.x - 18, top, top - 20);
    runTo(pipe.x + 18, top);
    jump(pipe.x + (index === pipes.length - 1 ? 80 : 96), FLOOR, top - 20);
    if (index === ledges.length) return;

    for (const offset of [48, 112]) {
      runTo(ledges[index] + offset);
      const strikes = [];
      const coins = offset === 48 ? 2 : 3;
      for (let i = 0; i < coins; i++) {
        poseFor('step', 0.13);
        const contact = BLOCK_Y + 32 + ROBOT_HEIGHT;
        const start = time;
        jump(x, FLOOR, contact);
        strikes.push((start + time) / 2);
      }
      hits.set(x, strikes);
    }
  });
  runTo(WIDTH + 24);
  return { motion, poses, hits, exit: time };
}

const route = planRun();
const DUR = Math.ceil(route.exit + 1.3);

function robot() {
  const frames = Object.entries(route.poses).map(([pose, windows]) =>
    `<g opacity="0">${track('opacity', visibility(windows), true)}<use href="#${pose}"/></g>`
  );
  return `<g transform="translate(-24 0)">${track('transform', route.motion)}${frames.join('')}</g>`;
}

function coinPop(x, t) {
  const arc = [];
  for (let i = 0; i <= 12; i++) {
    const y = 33 + 48 * ((i - 7) / 7) ** 2;
    arc.push({ t: t + i * 0.04, v: [x, y] });
  }
  const spin = [1, 0.6, 0.2, 0.6, 1, 0.6, 0.2, 0.6, 1].map((scale, i) =>
    ({ t: t + i * 0.06, v: [scale, 1] }));
  return `<g opacity="0">
  ${track('opacity', visibility([[t, t + 0.48]]), true)}
  ${track('transform', arc)}
  <g>${track('transform', spin, false, 'scale')}<use href="#coin"/></g>
</g>
<g transform="translate(${x} 42)" opacity="0">
  ${track('opacity', [{ t: 0, v: 0 }, { t: t + 0.24, v: 0 }, { t: t + 0.42, v: 1 }, { t: t + 0.59, v: 0 }])}
  <use href="#shine" x="-17" y="6"/><use href="#shine" x="15" y="-12"/><use href="#shine" y="14"/>
</g>`;
}

function floatingBlock(x) {
  const hits = route.hits.get(x);
  if (!hits) return `<use href="#brick" x="${x - 16}" y="${BLOCK_Y}"/>`;

  const bounce = hits.flatMap(t => [
    { t, v: [0, 0] }, { t: t + 0.08, v: [0, -8] }, { t: t + 0.2, v: [0, 0] },
  ]);
  return `<g transform="translate(${x - 16} ${BLOCK_Y})">
  <g>${track('transform', bounce)}
    <use href="#spent"/>
    <g>${track('opacity', [{ t: 0, v: 1 }, { t: hits.at(-1), v: 0 }], true)}<use href="#gold"/></g>
  </g>
</g>`;
}

function terrain() {
  const parts = [];
  for (let x = 0; x < WIDTH; x += 32) {
    parts.push(`<use href="#brick" x="${x}" y="${FLOOR}"/>`);
  }
  parts.push(...pipes.map(pipeArt));
  for (const left of ledges) {
    for (let i = 0; i < 5; i++) parts.push(floatingBlock(left + 16 + i * 32));
  }
  return parts.join('\n');
}

// Give the gold blocks and pipes priority when the calendar has few active days.
// Extra active days subdivide existing tiles, so every destination is unique.
function destinations(count) {
  const tiles = [];
  const add = (x, y) => tiles.push({ x, y, width: 32, height: 32 });
  for (const x of route.hits.keys()) add(x - 16, BLOCK_Y);
  for (const { x, height } of pipes) {
    for (let y = FLOOR - height; y < FLOOR; y += 32) {
      add(x - 32, y);
      add(x, y);
    }
  }
  for (let x = 0; x < WIDTH; x += 32) add(x, FLOOR);
  for (const offset of [64, 0, 128]) {
    for (const left of ledges) add(left + offset, BLOCK_Y);
  }

  // Split the largest pieces first, alternating horizontal and vertical cuts.
  while (tiles.length < count) {
    const tile = tiles.shift();
    if (tile.width >= tile.height) {
      tile.width /= 2;
      tiles.push(tile, { ...tile, x: tile.x + tile.width });
    } else {
      tile.height /= 2;
      tiles.push(tile, { ...tile, y: tile.y + tile.height });
    }
  }
  return tiles.slice(0, count).sort((a, b) => a.x - b.x || b.y - a.y);
}

function walk(day, tile) {
  let { x, y } = day;
  const targetX = tile.x + tile.width / 2;
  const targetY = tile.y + tile.height / 2;
  const positions = [[x, y]];
  while (x !== targetX) {
    x += Math.sign(targetX - x) * Math.min(STEP, Math.abs(targetX - x));
    positions.push([x, y]);
  }
  while (y !== targetY) {
    y += Math.sign(targetY - y) * Math.min(STEP, Math.abs(targetY - y));
    positions.push([x, y]);
  }
  return positions;
}

function buildWorld(weeks, theme) {
  const active = [];
  const inactive = [];
  const left = WIDTH / 2 - Math.floor(weeks.length / 2) * STEP;
  weeks.forEach((week, column) => {
    for (let row = 6; row >= 0; row--) {
      const level = week[row];
      if (level === null) continue;
      const x = left + column * STEP;
      const y = HEIGHT / 2 + (row - 3) * STEP;
      if (level > 0) {
        active.push({ x, y, level });
      } else {
        inactive.push(`<rect x="${x - 7}" y="${y - 7}" width="14" height="14" rx="3"/>`);
      }
    }
  });

  const fadeGray = track('opacity', [
    { t: 1.5, v: 1 }, { t: 2.2, v: 0 },
    { t: DUR - 0.8, v: 0 }, { t: DUR - 0.65, v: 1 },
  ]);
  const cells = [`<g fill="${theme.levels[0]}">${fadeGray}${inactive.join('')}</g>`];
  const reveal = [];
  const tiles = destinations(active.length);
  const paths = tiles.map((tile, i) => walk(active[i], tile));
  const lastIndex = Math.max(1, active.length - 1);
  // Stagger departures over 25 ticks. Leave a pause after the last arrival.
  const delay = 25 / lastIndex;
  const totalTicks = Math.max(1, ...paths.map((path, i) => path.length - 1 + i * delay));
  const tick = (PAINT_START - 1.6 - 0.9) / totalTicks;
  tiles.forEach(({ x, y, width, height }, i) => {
    const day = active[i];
    const start = 1.6 + i * delay * tick;
    const paint = PAINT_START + (PAINT_END - PAINT_START) * i / lastIndex;
    const steps = paths[i].map((position, step) => ({ t: start + step * tick, v: position }));
    // Reset only while hidden. The next visible frame is the original calendar.
    steps.push({ t: DUR - 0.8, v: [day.x, day.y] });
    const move = track('transform', steps, true);
    const hide = track('opacity', [
      { t: 0, v: 1 }, { t: paint, v: 0 }, { t: DUR - 0.65, v: 1 },
    ], true);
    const grow = track('transform', [
      { t: PAINT_START - 0.75, v: [1, 1] },
      { t: PAINT_START - 0.4, v: [(width - 2) / 14, (height - 2) / 14] },
      { t: DUR - 1, v: [(width - 2) / 14, (height - 2) / 14] },
      { t: DUR - 0.8, v: [1, 1] },
    ], false, 'scale');
    cells.push(`<g transform="translate(${day.x} ${day.y})">${move}${hide}<rect x="-7" y="-7" width="14" height="14" rx="2" fill="${theme.levels[day.level]}">${grow}</rect></g>`);
    const show = track('width', [{ t: 0, v: 0 }, { t: paint, v: width }], true);
    reveal.push(`<rect x="${x}" y="${y}" width="0" height="${height}">${show}</rect>`);
  });
  return { cells: cells.join('\n'), reveal: reveal.join('\n'), count: active.length };
}

function scene({ weeks, date }, theme) {
  const sky = track('opacity', [{ t: 0, v: 0 }, { t: PAINT_START - 0.2, v: 0 }, { t: PAINT_END, v: 1 }]);
  const { cells, reveal, count } = buildWorld(weeks, theme);
  const fadeOut = track('opacity', [{ t: DUR - 0.8, v: 1 }, { t: DUR - 0.15, v: 0 }]);
  const fadeIn = track('opacity', [
    { t: 0, v: 1 }, { t: DUR - 0.8, v: 1 }, { t: DUR - 0.65, v: 0 }, { t: DUR, v: 1 },
  ]);
  const coins = [...route.hits].slice(0, count).flatMap(([x, hits]) => hits.map(t => coinPop(x, t)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<title>Contribution Coin Run</title>
<desc>Through ${date}, ${count} active days move one square at a time to form brick platforms, pipes and gold blocks. A little robot jumps to collect the coins and runs off to the right.</desc>
${definitions()}
<linearGradient id="sky" x2="0%" y2="100%">
  <stop stop-color="${theme.sky[0]}"/><stop offset=".5" stop-color="${theme.sky[1]}"/><stop offset="1" stop-color="${theme.sky[2]}"/>
</linearGradient>
<rect width="100%" height="100%" fill="${theme.background}"/>
<clipPath id="reveal">${reveal}</clipPath>
<g>
${fadeOut}
<rect width="100%" height="100%" fill="url(#sky)" opacity="0">${sky}</rect>
<g clip-path="url(#reveal)" shape-rendering="crispEdges">${terrain()}</g>
<g shape-rendering="crispEdges">
${robot()}
${coins.join('\n')}
</g>
</g>
<g>${fadeIn}
${cells}
</g>
</svg>
`;
}

async function main() {
  const calendar = await fetchCalendar();
  const dist = path.join(__dirname, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  for (const [name, theme] of Object.entries(themes)) {
    fs.writeFileSync(path.join(dist, `contribution-run-${name}.svg`), scene(calendar, theme));
  }
  console.log(`Rendered both themes for ${user}'s public contribution calendar through ${calendar.date}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Contribution animation update failed: ${error.message}`);
    process.exitCode = 1;
  });
}
