/* Snake levels: 20 levels in 4 worlds. Each level has obstacle blocks, speed, a bite goal and "gates".
   A gate is an opening in the arena wall: leave through it and you come out on the opposite side.
   gc = columns that open on the top and bottom edges, gr = rows that open on the left and right edges. */
(() => {
'use strict';
const COLS = 20, ROWS = 30;
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const rect = (x, y, w, h) => { const a = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) a.push([x + i, y + j]); return a; };
const hbar = (y, x0, x1) => rect(x0, y, x1 - x0 + 1, 1);
const vbar = (x, y0, y1) => rect(x, y0, 1, y1 - y0 + 1);
const ring = (x, y, w, h, gaps = []) => {
  const a = [...hbar(y, x, x + w - 1), ...hbar(y + h - 1, x, x + w - 1), ...vbar(x, y + 1, y + h - 2), ...vbar(x + w - 1, y + 1, y + h - 2)];
  return a.filter(([cx, cy]) => !gaps.some(([gx, gy]) => gx === cx && gy === cy));
};
const gapsH = (y, xs) => xs.map(x => [x, y]), gapsV = (x, ys) => ys.map(y => [x, y]);
const corners = s => [...rect(2, 3, s, s), ...rect(COLS - 2 - s, 3, s, s), ...rect(2, ROWS - 3 - s, s, s), ...rect(COLS - 2 - s, ROWS - 3 - s, s, s)];
const cross = (cx, cy, r) => { const a = []; for (let k = 1; k <= r; k++) a.push([cx - k, cy], [cx + k, cy], [cx, cy - k], [cx, cy + k]); return a; };
// lanes: bars across the arena, each with a gap at alternating ends, so the snake zig-zags through
const lanesH = (ys, gap) => ys.flatMap((y, k) => k % 2 ? hbar(y, gap, COLS - 1) : hbar(y, 0, COLS - 1 - gap));
const lanesV = (xs, gap) => xs.flatMap((x, k) => k % 2 ? vbar(x, gap, ROWS - 1) : vbar(x, 0, ROWS - 1 - gap));
function scatter(seed, n, s) {   // repeatable pseudo-random blocks
  let t = seed >>> 0; const rnd = () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ t >>> 15, 1 | t); r ^= r + Math.imul(r ^ r >>> 7, 61 | r); return ((r ^ r >>> 14) >>> 0) / 4294967296; };
  const a = []; for (let k = 0; k < n; k++) a.push(...rect(1 + Math.floor(rnd() * (COLS - 2 - s)), 1 + Math.floor(rnd() * (ROWS - 2 - s)), s, s)); return a;
}
const G = range;
const g1 = G(8, 11), g2 = G(13, 16), g1n = G(9, 10), g2n = G(14, 15);
const sw = (x, y, a) => a;   // readability marker

// [name, base ms per step, palette, gate columns, gate rows, obstacle builder]
const DEFS = [
  // World 1: Meadow
  ['First bite',      210, 0, G(7, 12), G(12, 17), () => []],
  ['Stepping stones', 200, 0, g1, g2, () => [...rect(4, 6, 2, 2), ...rect(14, 6, 2, 2), ...rect(4, 22, 2, 2), ...rect(14, 22, 2, 2)]],
  ['Corners',         195, 0, g1, g2, () => corners(3)],
  ['Two walls',       190, 0, g1, g2, () => [...hbar(8, 1, 12), ...hbar(21, 7, 18)]],
  ['The ring',        185, 0, g1n, g2n, () => ring(5, 9, 10, 12, [...gapsH(9, [9, 10]), ...gapsH(20, [9, 10])])],
  // World 2: Desert
  ['Cacti',           180, 1, g1, g2, () => scatter(11, 12, 2)],
  ['Dunes',           176, 1, [], G(13, 16), () => lanesV([4, 9, 14], 6)],
  ['Oasis',           172, 1, g1n, g2n, () => [...cross(10, 15, 6), ...corners(2)]],
  ['Switchbacks',     168, 1, g1, [], () => lanesH([6, 11, 19, 24], 4)],
  ['Mirage',          165, 1, g1n, g2n, () => [...ring(4, 8, 12, 14, [...gapsH(8, [9, 10]), ...gapsH(21, [9, 10]), ...gapsV(4, [14, 15]), ...gapsV(15, [14, 15])]), ...scatter(7, 6, 1)]],
  // World 3: Ice
  ['Frozen pond',     160, 2, g1, g2, () => scatter(21, 18, 2)],
  ['Ice lanes',       156, 2, g1n, [], () => lanesH([5, 9, 13, 17, 21, 25], 3)],
  ['Double ring',     152, 2, g1n, g2n, () => [...ring(3, 6, 14, 18, [...gapsH(6, [9, 10]), ...gapsH(23, [9, 10]), ...gapsV(3, [14, 15])]), ...ring(7, 11, 6, 8, [...gapsV(7, [14, 15]), ...gapsV(12, [14, 15])])]],
  ['Snowflake',       148, 2, g1n, g2n, () => [...cross(10, 15, 9), ...corners(4), ...scatter(14, 5, 1)]],
  ['Glacier',         145, 2, [], g2n, () => [...lanesV([3, 7, 11, 15], 7), ...scatter(15, 5, 2)]],
  // World 4: Lava
  ['Embers',          140, 3, g1n, g2n, () => scatter(31, 22, 2)],
  ['Magma maze',      136, 3, g1n, [], () => lanesH([4, 8, 12, 18, 22, 26], 3)],
  ['Caldera',         132, 3, g1n, g2n, () => [...ring(2, 4, 16, 22, [...gapsH(4, [9, 10]), ...gapsH(25, [9, 10]), ...gapsV(2, [14, 15]), ...gapsV(17, [14, 15])]), ...ring(6, 10, 8, 10, [...gapsH(10, [9, 10]), ...gapsH(19, [9, 10])])]],
  ['Inferno',         128, 3, [10], g2n, () => [...lanesV([3, 6, 9, 12, 15, 18], 5), ...scatter(41, 4, 1)]],
  ['Core meltdown',   124, 3, [10], [15], () => [...corners(4), ...ring(5, 9, 10, 12, [...gapsH(9, [9, 10]), ...gapsH(20, [9, 10]), ...gapsV(5, [14, 15]), ...gapsV(14, [14, 15])]), ...scatter(51, 12, 1), ...lanesH([7, 22], 4)]],
];
const START = { x: 10, y: 15 };   // the snake always starts here, heading right, with this zone kept clear
const clear = ([x, y]) => x >= 5 && x <= 14 && y >= 13 && y <= 17;

const list = DEFS.map((d, i) => {
  const obs = new Uint8Array(COLS * ROWS);
  d[5]().forEach(c => { if (!clear(c) && c[0] >= 0 && c[0] < COLS && c[1] >= 0 && c[1] < ROWS) obs[c[1] * COLS + c[0]] = 1; });
  return { name: d[0], ms: d[1], pal: d[2], gc: new Set(d[3]), gr: new Set(d[4]), obs, goal: 10 + i, world: Math.floor(i / 5) };
});

// cells the snake can really reach from the start, counting the wrap-around gates
function reachable(cfg) {
  const seen = new Uint8Array(COLS * ROWS), q = [START.y * COLS + START.x]; seen[q[0]] = 1;
  for (let h = 0; h < q.length; h++) {
    const x = q[h] % COLS, y = (q[h] / COLS) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let nx = x + dx, ny = y + dy;
      if (nx < 0) { if (!cfg.gr.has(y)) continue; nx = COLS - 1; } else if (nx >= COLS) { if (!cfg.gr.has(y)) continue; nx = 0; }
      if (ny < 0) { if (!cfg.gc.has(x)) continue; ny = ROWS - 1; } else if (ny >= ROWS) { if (!cfg.gc.has(x)) continue; ny = 0; }
      const k = ny * COLS + nx; if (seen[k] || cfg.obs[k]) continue; seen[k] = 1; q.push(k);
    }
  }
  return seen;
}
const pal = [
  { bg: '#9bbc0f', bg2: '#8bac0f', ink: '#0f380f', mid: '#306230', name: 'Meadow' },
  { bg: '#e8c872', bg2: '#dcb95f', ink: '#4a2e0a', mid: '#8a6a2a', name: 'Desert' },
  { bg: '#bfe3ef', bg2: '#aad6e6', ink: '#0d3550', mid: '#4a7f9c', name: 'Ice' },
  { bg: '#e0603a', bg2: '#d4562f', ink: '#2a0a04', mid: '#7a2c14', name: 'Lava' },
];
const endless = { name: 'Endless', pal: 0, gc: new Set(G(8, 11)), gr: new Set(G(13, 16)), obs: new Uint8Array(COLS * ROWS) };
window.SnakeLevels = { COLS, ROWS, START, list, reachable, pal, worlds: pal.map(p => p.name), endless, GOAL: i => 10 + i,
  points: (i, secs) => Math.round(1000 + 200 * i + Math.max(0, 100 - secs) * 10) };
})();
