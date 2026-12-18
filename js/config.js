/* Shared constants. Loaded first, so every other script can use them. */
const W = 360, H = 760, CS = 6, COLS = 60, ROWS = 76;   // canvas size in px, cell size, grid size in cells
const FLOORY = ROWS * CS;            // where the dirt field ends and the court begins
const PADY = H - 96, PH = 7, K = 2;  // paddle y, paddle thickness, canvas supersampling
const R = 2.6;                       // ball radius
const MAXB = 320;                    // cap on simultaneous balls
const BASE_PAD = 64;                 // paddle width
const START_LIVES = 3;

// Ball speed: each level starts at speedFor(level) and creeps up to at most SPEED_CAP times that.
const speedFor = i => Math.min(3.5, 2.6 + i * 0.04);
const SPEED_CAP = 1.3;

const STORE_KEY = 'paddleton.v1';                       // browser storage key for progress
const BOT_LINK = 'https://t.me/PaddletongameBot/play';  // link used by the Share button
