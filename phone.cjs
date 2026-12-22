'use strict';
// The text is taken a chunk at a time. A chunk is read from its last byte to its first and its answers are written
// from the end of memory down, so a 00, 011 or trunk 0 is dropped and a +1 is added without moving the digits after it.
const fs = require('fs');

// One small block of memory holds the tables, the chunk and its answers. Every chunk uses the same pages again.
const CHUNK = 1 << 16;
const ROOM = 1 << 20; // more than the tables, a chunk and 8 bytes of answer for each byte of a chunk of empty lines
const KIND = 1024, NEXT = 2048, PLAN = 4096, TEXT = PLAN + 4096 * 4;
const heap = new ArrayBuffer(ROOM);
const bytes = Buffer.from(heap);
const words = new Int32Array(heap);

// weight[byte], at address 0, is what a byte adds to the running sum of its line. Bits 0-19 of the sum are the address
// the next byte is stored at, which a digit or a plus lowers by 1. Bits 20-25 count the plus signs and bits 26-31 the
// letters and all other characters that are no noise. A line has 64 characters at most: only 64 letters wrap to 0,
// and that line has no digit.
const weight = words.subarray(0, 256).fill(1 << 26);
weight.fill(-1, 48, 58);
weight[43] = (1 << 20) - 1;
for (const byte of [9, 10, 13, 32, 40, 41, 45, 46, 47]) weight[byte] = 0;

// The extension of a line, read backwards from the line's end: next[state + kind[byte]] is the next state.
const kind = bytes.subarray(KIND, KIND + 256);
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
const MARKER = 19 * KINDS; // a whole marker (304 in `solve`)
const BROKEN = MARKER + 1;
const next = new Uint16Array(heap, NEXT, MARKER).fill(BROKEN);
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

// plan[first three digits, a hex digit each]: bit n is set when a number of n digits is good, a trunk 0 seen in the
// three digits included. The other bits: NO0, the fourth digit may not be 0; CUT2, the third digit is a trunk 0 to
// drop; CUT3, a 0 as the fourth digit is one.
const NO0 = 1 << 16, CUT2 = 1 << 17, CUT3 = 1 << 18;
const plan = words.subarray(PLAN >> 2, TEXT >> 2);
const rows = (codes, trunk, ...lengths) => {
  for (const code of codes) {
    const size = code.length;
    let good = 0;
    for (const n of lengths) good |= 1 << (n + size);
    const from = parseInt(code, 16);
    if (size === 3) plan[from] = good | (trunk ? CUT3 : NO0);
    else {
      plan.fill(good, from * 16 + 1, from * 16 + 10);
      if (trunk) plan[from * 16] = (good << 1) | CUT2 | NO0;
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
plan.fill(0x3f00, 0x390, 0x39a); // Italy, 6 to 11 digits, keeps its 0
plan.fill(1 << 11, 0x120, 0x1a0); // North America, 10 digits from 2 to 9

// A run is so short that warming up and optimizing plain JavaScript costs more than the work itself. This function is
// written in the asm.js subset, whose types stand in the source, so V8 compiles it once, before its first call.
function Solver(stdlib, foreign, heap) {
  'use asm';
  var u8 = new stdlib.Uint8Array(heap);
  var u16 = new stdlib.Uint16Array(heap);
  var i32 = new stdlib.Int32Array(heap);

  // Answers the lines that end at bytes i down to stop + 1. Their answers end at byte o - 1; returns where they start.
  function solve(i, stop, o) {
    i = i | 0;
    stop = stop | 0;
    o = o | 0;
    var b = 0, sum = 0, p = 0, n = 0, state = 0, j = 0, tail = 0, plus = 0, zero = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0, info = 0, cut = 0;
    while ((i | 0) > (stop | 0)) {
      o = (o - 1) | 0;
      u8[o >> 0] = 10;
      j = i;
      sum = (o - 1) | 0;
      // Every byte is stored, and the place to store moves on only past a digit or a plus.
      do {
        i = (i - 1) | 0;
        b = u8[i >> 0] | 0;
        u8[(sum & 1048575) >> 0] = b;
        sum = (sum + (i32[(b << 2) >> 2] | 0)) | 0;
      } while ((b | 0) != 10);
      if (sum >>> 26) {
        // Letters: read the extension back to its marker and add up what it holds.
        state = 0;
        tail = 0;
        do {
          j = (j - 1) | 0;
          b = u8[j >> 0] | 0;
          tail = (tail + (i32[(b << 2) >> 2] | 0)) | 0;
          state = u16[(2048 + ((state + (u8[(1024 + b) >> 0] | 0)) << 1)) >> 1] | 0;
        } while ((state | 0) < 304);
        if ((state | 0) == 304) {
          // Take the extension out of the sum, and move the last 18 characters before it over its digits. A longer
          // number is too long however it begins.
          sum = (sum - tail) | 0;
          tail = (0 - tail) & 7;
          j = (o - 1) | 0;
          do {
            u8[j >> 0] = u8[(j - tail) >> 0] | 0;
            j = (j - 1) | 0;
          } while ((j | 0) >= ((o - 18) | 0));
        }
      }
      // What was kept starts at p. A + may only be its first character, so the count of plus signs is 1 or 0 with it.
      p = ((sum & 1048575) + 1) | 0;
      n = (o - p) | 0;
      plus = ((u8[p >> 0] | 0) == 43) | 0;
      sum = ((sum >>> 20) - plus) | 0;
      p = (p + plus) | 0;
      d0 = u8[p >> 0] | 0;
      d1 = u8[(p + 1) >> 0] | 0;
      // Without a +: drop 00 or 011, or put a 1 before ten digits that begin with 2 to 9.
      zero = (((d0 | 0) == 48) & (plus ^ 1)) | 0;
      cut = (((d0 | 0) > 49) & ((n | 0) == 10) & (plus ^ 1)) | 0;
      j = (((d1 | 0) == 49) & ((u8[(p + 2) >> 0] | 0) == 49)) | 0;
      u8[(p - 1) >> 0] = 49;
      p = (p - cut + ((0 - zero) & ((((d1 | 0) == 48) << 1) + (j * 3 | 0)))) | 0;
      n = (o - p) | 0;
      d0 = u8[p >> 0] | 0;
      d1 = u8[(p + 1) >> 0] | 0;
      d2 = u8[(p + 2) >> 0] | 0;
      d3 = u8[(p + 3) >> 0] | 0;
      info = i32[(4096 + (((d0 & 15) << 10) | ((d1 & 15) << 6) | ((d2 & 15) << 2))) >> 2] | 0;
      zero = ((d3 | 0) == 48) | 0;
      j = (info >> 18) & zero;
      zero = (((info >> 16) & zero) | (j & ((u8[(p + 4) >> 0] | 0) == 48))) | 0;
      if (((info >> (n - j)) & ((n | 0) < 15) & ((sum | 0) == 0) & (zero ^ 1)) | 0) {
        // Move the calling code over a trunk 0. d2 is national after a code of two digits.
        cut = (info >> 17) & 1;
        p = (p + cut + j) | 0;
        u8[(p + 2) >> 0] = d2 + ((d3 - d2) & (0 - cut));
        u8[(p + 1) >> 0] = d1;
        u8[p >> 0] = d0;
        o = (p - 1) | 0;
        u8[o >> 0] = 43;
      } else {
        o = (o - 7) | 0;
        u8[o >> 0] = 73;
        u8[(o + 1) >> 0] = 78;
        u8[(o + 2) >> 0] = 86;
        u8[(o + 3) >> 0] = 65;
        u8[(o + 4) >> 0] = 76;
        u8[(o + 5) >> 0] = 73;
        u8[(o + 6) >> 0] = 68;
      }
    }
    return o | 0;
  }
  return { solve: solve };
}
const solve = Solver(globalThis, null, heap).solve;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir).find((f) => f.endsWith('.in'));
const input = fs.openSync(inDir + '/' + name, 'r');
const output = fs.openSync(outDir + '/' + name.slice(0, -3) + '.out', 'w');
bytes[TEXT] = 10; // so that the first line, like every other, has an LF before it
let end = TEXT;
for (;;) {
  const got = fs.readSync(input, bytes, end + 1, TEXT + CHUNK - end, null);
  end += got;
  if (got === 0) {
    if (end === TEXT) break;
    bytes[++end] = 10;
  }
  const last = bytes.lastIndexOf(10, end);
  for (let at = solve(last, TEXT, ROOM); at < ROOM;) at += fs.writeSync(output, bytes, at, ROOM - at);
  bytes.copyWithin(TEXT + 1, last + 1, end + 1);
  end += TEXT - last;
}
process.reallyExit(0);
