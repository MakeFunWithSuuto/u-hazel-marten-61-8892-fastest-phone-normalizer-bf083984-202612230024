'use strict';
// The file is read from its last byte to its first and the answers fill the output buffer from its end.
// Working backwards, a 00, 011 or trunk 0 is dropped and a +1 is added without moving the digits after it.
// A run is so short that compiling `solve` costs as much as running it, so the rules live in tables
// and `solve` stays small.
const fs = require('fs');

// V8 settings: optimize `solve` after a few calls, on this thread, and always whole (never from inside a loop), which
// lets the compiler treat the tables and buffers below as constants. The binding is the one node:v8 wraps;
// loading node:v8 itself takes 3 ms of CPU.
process.noDeprecation = true;
const setFlag = process.binding('v8').setFlagsFromString;
setFlag('--no-concurrent-recompilation');
setFlag('--no-use-osr');
setFlag('--invocation-count-for-turbofan=20');

// weight[byte] is added up over a line: digits in bits 0-6, plus signs in 7-13, letters and # in 14-20, bad bytes above.
const A_PLUS = 1 << 7, A_LETTER = 1 << 14, A_BAD = 1 << 21;
const weight = new Int32Array(256).fill(A_BAD);
weight.fill(1, 48, 58);
weight.fill(A_LETTER, 65, 91);
weight.fill(A_LETTER, 97, 123);
weight[35] = A_LETTER;
weight[43] = A_PLUS;
for (const byte of [9, 10, 13, 32, 40, 41, 45, 46, 47]) weight[byte] = 0;

// The extension of a line, read backwards from the line's end: next[state + kind[byte]] is the next state.
const kind = new Uint8Array(256);
const KINDS = 16;
const letters = '\0 0.xetnsio#';
for (let k = 1; k < letters.length; k++) {
  kind[letters.charCodeAt(k)] = k;
  if (k > 3 && k < 11) kind[letters.charCodeAt(k) - 32] = k;
}
kind.fill(2, 48, 58);
kind[9] = kind[13] = 1;
const START = 0; // blanks at the line's end, then states 1 to 6 for as many digits
const GAP = 7 * KINDS; // blanks between the marker and the digits
const DOT = 8 * KINDS; // the dot of "ext."
const WORD = 9 * KINDS; // t, xt, then n, on, ion, ... xtension
const MARKER = 19 * KINDS; // a whole marker
const BROKEN = MARKER + 1;
const next = new Uint16Array(MARKER).fill(BROKEN);
next[START + 1] = START;
next[START + 2] = KINDS;
for (let s = KINDS; s <= GAP; s += KINDS) {
  if (s < GAP - KINDS) next[s + 2] = s + KINDS;
  next[s + 1] = GAP;
  next[s + 3] = DOT;
  next[s + 4] = next[s + 11] = MARKER;
  next[s + 6] = WORD;
  next[s + 7] = WORD + 2 * KINDS;
}
next[DOT + 6] = WORD;
[4, 5, 10, 9, 8, 7, 5, 6, 4, 5].forEach((k, j) => {
  next[WORD + j * KINDS + k] = j === 1 || j === 9 ? MARKER : WORD + (j + 1) * KINDS;
});

// plan[first four digits, a hex digit each]: bit n is set when a number of n digits (calling code and trunk 0
// included) is good; CUT2 and CUT3 say that a trunk 0 follows a calling code of two or three digits.
const CUT2 = 1 << 16, CUT3 = 1 << 17;
const plan = new Int32Array(65536);
const rows = (codes, trunk, ...lengths) => {
  for (const code of codes) {
    const size = code.length;
    const span = 1 << (16 - 4 * size);
    const from = parseInt(code, 16) * span;
    const lead = span >> 4;
    let good = 0;
    for (const n of lengths) good |= 1 << (n + size);
    plan.fill(good, from + lead, from + span);
    if (trunk) {
      if (size === 2) plan.fill((good << 1) | CUT2, from + 1, from + lead);
      else plan[from] = (good << 1) | CUT3;
    }
  }
};
rows(['34', '48', '56', '351', '420'], false, 9);
rows(['45', '47', '65', '852'], false, 8);
rows(['30', '52'], false, 10);
rows(['27', '31', '33', '40', '41', '61', '94', '212', '254', '380', '966'], true, 9);
rows(['90', '91'], true, 10);
rows(['32', '51', '66', '886', '971', '972'], true, 8, 9);
rows(['44', '81', '84', '92'], true, 9, 10);
rows(['55', '86'], true, 10, 11);
rows(['20', '60', '64', '82'], true, 8, 9, 10);
rows(['46', '353'], true, 7, 8, 9);
rows(['49'], true, 6, 7, 8, 9, 10, 11);
rows(['234'], true, 8, 10);
plan.fill(0x3f00, 0x3900, 0x3a00); // Italy, 6 to 11 digits, keeps its 0
plan.fill(1 << 11, 0x1200, 0x1a00); // North America, 10 digits from 2 to 9

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir).find((f) => f.endsWith('.in'));
const fd = fs.openSync(inDir + '/' + name, 'r');
const size = fs.fstatSync(fd).size;
const text = Buffer.allocUnsafeSlow(size + 2);
text[0] = 10; // so that the first line, like every other, has an LF before it
let end = 0;
for (let got; end < size && (got = fs.readSync(fd, text, end + 1, size - end, null)) > 0;) end += got;
if (end > 0 && text[end] !== 10) text[++end] = 10;
const room = end * 8 + 80; // an empty line grows from 1 byte to 8; pages never written cost nothing
const out = Buffer.allocUnsafeSlow(room + 8);
const view = new DataView(out.buffer);
let at = end;

// Answers the lines that end from text[i] down to text[stop + 1]. Their answers end at out[o - 1]; returns where
// they start and leaves the LF of the next line to answer in `at`.
function solve(i, stop, o) {
  while (i > stop) {
    out[--o] = 10;
    const line = i;
    let sum = 0;
    let b = 0;
    do {
      b = text[--i];
      out[o - 1 - (sum & 127)] = b;
      sum += weight[b];
    } while (b !== 10);
    if (sum >= A_LETTER && sum < A_BAD) {
      let j = line;
      let s = START;
      do s = next[s + kind[text[--j]]];
      while (s < MARKER);
      if (s === MARKER) {
        sum = 0;
        do {
          b = text[--j];
          out[o - 1 - (sum & 127)] = b;
          sum += weight[b];
        } while (b !== 10);
      }
    }
    let n = sum & 127;
    let p = o - n;
    let word = view.getInt32(p);
    if (sum < A_PLUS) {
      if (word >> 16 === 0x3030) p += 2;
      else if (word >> 8 === 0x303131) p += 3;
      else if (n === 10 && word >= 0x32000000) out[--p] = 49;
      word = view.getInt32(p);
      n = o - p;
    } else {
      let j = i;
      do b = text[++j];
      while (weight[b] === 0);
      if (b !== 43 || sum >= 2 * A_PLUS) n = 99;
    }
    let four = word & 0x0f0f0f0f;
    four = (four | (four >> 4)) & 0xff00ff;
    const info = plan[(four | (four >> 8)) & 0xffff];
    if (n < 15 && (info >> n) & 1 && (info < CUT3 || out[p + 4] !== 48)) {
      if (info < CUT2) p--;
      else if (info < CUT3) word = (word & 0xffff0000) | ((word & 255) << 8);
      view.setInt32(p, 0x2b000000 | (word >> 8));
      o = p;
    } else {
      o -= 7;
      view.setInt32(o, 0x494e5641);
      view.setInt32(o + 4, 0x4c49440a);
    }
  }
  at = i;
  return o;
}

let start = room;
while (at > 0) start = solve(at, Math.max(at - 1024, 0), start);
fs.writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', out.subarray(start, room));
process.reallyExit(0);
