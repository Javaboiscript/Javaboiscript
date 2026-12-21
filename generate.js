const fs = require('node:fs');
const path = require('node:path');

const DAY = 86400000;
const user = process.env.GH_USER || 'Javaboiscript';
const WIDTH = 960;
const HEIGHT = 256;
const FLOOR = 224;
const STEP = 16;
const BLOCK_Y = 96;
const PLAYER_HEIGHT = 42;
const FRAME_SIZE = 32;
const frames = ['idle', 'stride', 'step', 'sprint', 'rise', 'fall'];
const spriteSheet = fs.readFileSync(path.join(__dirname, 'sprites', 'mario.png')).toString('base64');
const EXPAND_START = 1.6;
const MOVE_START = 2.8;
const PAINT_START = 9;
const PAINT_END = 11.6;

const themes = {
  dark: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
  light: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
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
  const values = keys.map(({ v }) => {
    if (Array.isArray(v)) return v.map(f2).join(' ');
    return typeof v === 'number' ? f2(v) : v;
  }).join(';');
  return `<${tag} dur="${DUR}s" repeatCount="indefinite" calcMode="${discrete ? 'discrete' : 'linear'}" keyTimes="${times}" values="${values}"/>`;
}
const visibility = (windows) => {
  const points = [{ t: 0, v: 0 }];
  for (const [a, b] of windows) points.push({ t: a, v: 1 }, { t: b, v: 0 });
  return points;
};

// A frame's origin is the midpoint between the feet. Embed the sheet once
// so the README animation can play as a standalone SVG.
function definitions() {
  const width = FRAME_SIZE * frames.length;
  return `<defs>
<rect id="cell" x="1" y="1" width="${STEP - 2}" height="${STEP - 2}" rx="3"/>
<image id="mario" width="${width}" height="${FRAME_SIZE}" style="image-rendering:pixelated" href="data:image/png;base64,${spriteSheet}"/>
<clipPath id="frame"><rect x="0" y="0" width="${FRAME_SIZE}" height="${FRAME_SIZE}"/></clipPath>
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

// All positions use Mario's feet. Reuse the instant of contact for the
// head, the block recoil, the coin launch and the final change to brown.
function planRun() {
  let x = -24;
  let time = PAINT_END + 0.35;
  const motion = [{ t: time, v: [x, FLOOR] }];
  const poses = Object.fromEntries(frames.map(frame => [frame, []]));
  const cycle = ['stride', 'step', 'sprint', 'step'];
  let nextStep = 0;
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
      poseFor(cycle[nextStep], duration);
      nextStep = (nextStep + 1) % cycle.length;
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
    poseFor('rise', rise / 27);
    poseFor('fall', fall / 27);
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
        poseFor('idle', 0.13);
        const contact = BLOCK_Y + 31 + PLAYER_HEIGHT;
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

function mario() {
  const poses = frames.map((name, index) => {
    const show = track('opacity', visibility(route.poses[name]), true);
    return `<g opacity="0">${show}<use href="#mario" x="${-index * FRAME_SIZE}"/></g>`;
  });
  return `<g transform="translate(-24 0)">${track('transform', route.motion)}
  <g transform="translate(${-PLAYER_HEIGHT / 2} ${-PLAYER_HEIGHT}) scale(${PLAYER_HEIGHT / FRAME_SIZE})" clip-path="url(#frame)">
    ${poses.join('\n')}
  </g>
</g>`;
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

const blockColors = { brown: '#a85b32', green: '#25a746', gold: '#ffbf19' };

function blockFill(original, tile, paint) {
  const colors = [
    { t: 0, v: original },
    { t: paint, v: tile.color },
  ];
  if (tile.hits) colors.push({ t: tile.hits.at(-1), v: blockColors.brown });
  colors.push({ t: DUR - 0.65, v: original });
  return track('fill', colors, true);
}

function recoil(hits) {
  if (!hits) return '';
  const bounce = hits.flatMap(t => [
    { t, v: [0, 0] }, { t: t + 0.08, v: [0, -8] }, { t: t + 0.2, v: [0, 0] },
  ]);
  return track('transform', bounce);
}

// Each landscape block occupies four calendar cells on the same 16px grid.
function destinations() {
  const blocks = [];
  for (const [x, hits] of route.hits) blocks.push({ x: x - STEP, y: BLOCK_Y, color: blockColors.gold, hits });
  for (const left of ledges) blocks.push({ x: left + 64, y: BLOCK_Y, color: blockColors.brown });
  for (const { x, height } of pipes) {
    for (let y = FLOOR - height; y < FLOOR; y += 2 * STEP) {
      blocks.push({ x: x - 2 * STEP, y, color: blockColors.green });
      blocks.push({ x, y, color: blockColors.green });
    }
  }
  for (let x = 0; x < WIDTH; x += 2 * STEP) blocks.push({ x, y: FLOOR, color: blockColors.brown });

  blocks.sort((a, b) => a.x - b.x || b.y - a.y);
  return blocks.flatMap(block => [
    block,
    { ...block, x: block.x + STEP, copyAt: PAINT_START - 0.75 },
    { ...block, y: block.y + STEP, copyAt: PAINT_START - 0.45 },
    { ...block, x: block.x + STEP, y: block.y + STEP, copyAt: PAINT_START - 0.45 },
  ]);
}

function walk(day, tile) {
  let { x, y } = day;
  const positions = [[x, y]];
  while (x !== tile.x) {
    x += Math.sign(tile.x - x) * STEP;
    positions.push([x, y]);
  }
  while (y !== tile.y) {
    y += Math.sign(tile.y - y) * STEP;
    positions.push([x, y]);
  }
  return positions;
}

function calendarLayers(weeks) {
  const active = [];
  const rings = [];
  const columns = WIDTH / STEP;
  const rows = HEIGHT / STEP;
  const left = Math.floor((columns - weeks.length) / 2);
  const top = Math.floor((rows - 7) / 2);
  for (let column = 0; column < columns; column++) {
    for (let row = rows - 1; row >= 0; row--) {
      const week = column - left;
      const day = row - top;
      const level = weeks[week]?.[day];
      const x = column * STEP;
      const y = row * STEP;
      if (level > 0) active.push({ x, y, level });

      // Only real zero-activity days belong to the opening grid. Fill partial
      // weeks and the spaces under moving greens with the first outer ring.
      const ring = level === 0 ? 0 : Math.max(1, -week, week - weeks.length + 1, -day, day - 6);
      rings[ring] ??= [];
      rings[ring].push(`<use href="#cell" x="${x}" y="${y}"/>`);
    }
  }
  const grid = rings.map((cells, ring) => {
    if (ring === 0) return cells.join('');
    const start = EXPAND_START + (ring - 1) * 0.2;
    const end = DUR - 0.65 - (ring - 1) * 0.1;
    const show = track('opacity', visibility([[start, end]]), true);
    return `<g opacity="0">${show}${cells.join('')}</g>`;
  }).join('\n');
  return { active, grid };
}

function buildWorld(weeks, levels) {
  const { active, grid } = calendarLayers(weeks);
  if (!active.length) return { grid, cells: '', count: 0 };

  // Spread active days across the footprint. Sparse calendars supply copies,
  // while busier calendars can send several days to the same destination.
  const tiles = destinations();
  const count = Math.max(tiles.length, active.length);
  const paths = [];
  const copies = [];
  for (let i = 0; i < count; i++) {
    const day = active[Math.floor(i * active.length / count)];
    const tile = tiles[Math.floor(i * tiles.length / count)];
    const original = levels[day.level];
    const paint = PAINT_START + (PAINT_END - PAINT_START) * i / (count - 1);
    const square = `<g fill="${original}">${blockFill(original, tile, paint)}${recoil(tile.hits)}<use href="#cell"/></g>`;
    if (tile.copyAt && paths.at(-1)?.day === day) {
      const show = track('opacity', visibility([[tile.copyAt, DUR - 0.65]]), true);
      copies.push(`<g transform="translate(${tile.x} ${tile.y})" opacity="0">${show}${square}</g>`);
    } else {
      paths.push({ day, positions: walk(day, tile), square });
    }
  }

  // Stagger departures over 25 ticks. Finish moving before the copies appear.
  const delay = 25 / (paths.length - 1);
  const totalTicks = Math.max(...paths.map(({ positions }, i) => positions.length - 1 + i * delay));
  const tick = (PAINT_START - MOVE_START - 0.9) / totalTicks;
  const moving = paths.map(({ day, positions, square }, i) => {
    const start = MOVE_START + i * delay * tick;
    const steps = positions.map((position, step) => ({ t: start + step * tick, v: position }));
    steps.push({ t: DUR - 0.65, v: [day.x, day.y] });
    const duplicate = i > 0 && paths[i - 1].day === day;
    const show = duplicate ? track('opacity', visibility([[start, DUR - 0.65]]), true) : '';
    return `<g transform="translate(${day.x} ${day.y})">${track('transform', steps, true)}${show}${square}</g>`;
  });
  return { grid, cells: [...moving, ...copies].join('\n'), count: active.length };
}

function scene({ weeks, date }, levels) {
  const { grid, cells, count } = buildWorld(weeks, levels);
  const resetFade = track('opacity', [
    { t: 0, v: 1 }, { t: DUR - 1.1, v: 1 }, { t: DUR - 0.66, v: 0 },
    { t: DUR - 0.64, v: 0 }, { t: DUR, v: 1 },
  ]);
  const coins = [...route.hits].flatMap(([x, hits]) => hits.map(t => coinPop(x, t)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<title>Contribution Coin Run</title>
<desc>Through ${date}, ${count} active days move one square at a time to form brown platforms, green pipes and gold blocks. Mario jumps to collect the coins and runs off to the right.</desc>
${definitions()}
<g fill="${levels[0]}">${grid}</g>
<g>${resetFade}
${cells}
</g>
${count ? `<g shape-rendering="crispEdges">
${mario()}
${coins.join('\n')}
</g>` : ''}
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
