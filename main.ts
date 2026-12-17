// Fast top-10 word frequency counter — make.fun bounty
// "Fastest Top-10 Word Frequency Sprint in Node"
//
// Entry file: main.ts at the repository root, run as `node main.ts`
// (Node.js 22, type-stripping; plain JavaScript, no dependencies,
// standard library only, no network).
//
// How it is run in grading: the harness mounts one test case at a time —
// the single input file in MAKEFUN_INPUT_DIR (or /input) — and the program
// writes its answer to MAKEFUN_OUTPUT_DIR (or /output) as <id>.out.
// With file arguments it also works locally:
//   node main.ts in.txt out.txt
//
// Input: text of lowercase words a-z separated by whitespace.
// Output: the 10 most frequent words, one per line as "<word> <count>",
//   sorted by count descending, then word lexicographically ascending
//   (byte order, a word that begins another coming first).
//   Fewer than 10 distinct words -> output all of them.
//
// Speed idea: a custom open-addressing hash table keyed by (offset, length)
// slices of the input buffer, so no string is allocated per word occurrence.
// Words are compared byte for byte on a hash match, so hash collisions
// (including the deliberately colliding pairs in the hidden tests) can
// never merge two different words. Strings are built only for the final
// top-10 output lines. Counts are kept in a Float64Array, so counts past
// 65,535 are exact.

import fs from 'node:fs';
import path from 'node:path';

let inPath: string;
let outPath: string;
if (process.argv[2]) {
  // Local use: node main.ts in.txt out.txt
  inPath = process.argv[2];
  outPath = process.argv[3] ?? `${inPath}.out`;
} else {
  // Grading: read the single .in file in the input dir, write <id>.out.
  const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const names = fs.readdirSync(inDir).filter((f) => f.endsWith('.in'));
  if (names.length !== 1) {
    throw new Error(`expected exactly one .in file in ${inDir}, found ${names.length}`);
  }
  const id = names[0].slice(0, -3);
  inPath = path.join(inDir, names[0]);
  outPath = path.join(outDir, `${id}.out`);
  fs.mkdirSync(outDir, { recursive: true });
}

const buf = fs.readFileSync(inPath);
const n = buf.length;

// Open-addressing hash table, linear probing. len 0 marks an empty slot.
let cap = 1 << 16;
let mask = cap - 1;
let hashArr = new Uint32Array(cap);
let offArr = new Uint32Array(cap);
let lenArr = new Uint32Array(cap);
let cntArr = new Float64Array(cap);
let used = 0;

function grow(): void {
  const ncap = cap * 2;
  const nmask = ncap - 1;
  const nh = new Uint32Array(ncap);
  const no = new Uint32Array(ncap);
  const nl = new Uint32Array(ncap);
  const nc = new Float64Array(ncap);
  for (let i = 0; i < cap; i++) {
    if (lenArr[i] !== 0) {
      let j = hashArr[i] & nmask;
      while (nl[j] !== 0) j = (j + 1) & nmask;
      nh[j] = hashArr[i]; no[j] = offArr[i]; nl[j] = lenArr[i]; nc[j] = cntArr[i];
    }
  }
  cap = ncap; mask = nmask;
  hashArr = nh; offArr = no; lenArr = nl; cntArr = nc;
}

let start = -1;
for (let i = 0; i <= n; i++) {
  const c = i < n ? buf[i] : 0; // 0 sentinel flushes a trailing word
  if (c >= 97 && c <= 122) {
    if (start < 0) start = i;
  } else if (start >= 0) {
    const len = i - start;
    // djb2-style hash over the word bytes (bucketing only; words are
    // always compared byte for byte below, so collisions are harmless).
    let h = 5381;
    for (let j = start; j < i; j++) h = ((h << 5) + h + buf[j]) | 0;
    h >>>= 0;

    if ((used + 1) * 4 > cap * 3) grow();
    let idx = h & mask;
    while (true) {
      if (lenArr[idx] === 0) {
        hashArr[idx] = h; offArr[idx] = start; lenArr[idx] = len; cntArr[idx] = 1;
        used++;
        break;
      }
      if (hashArr[idx] === h && lenArr[idx] === len) {
        const o = offArr[idx];
        let same = true;
        for (let j = 0; j < len; j++) {
          if (buf[o + j] !== buf[start + j]) { same = false; break; }
        }
        if (same) { cntArr[idx]++; break; }
      }
      idx = (idx + 1) & mask;
    }
    start = -1;
  }
}

// Top 10: count desc, word (bytes) asc. Compare words directly in the buffer.
function wordLess(a: number, b: number): boolean {
  const la = lenArr[a], lb = lenArr[b];
  const oa = offArr[a], ob = offArr[b];
  const m = la < lb ? la : lb;
  for (let j = 0; j < m; j++) {
    const d = buf[oa + j] - buf[ob + j];
    if (d !== 0) return d < 0;
  }
  return la < lb;
}
function better(a: number, b: number): boolean {
  if (cntArr[a] !== cntArr[b]) return cntArr[a] > cntArr[b];
  return wordLess(a, b);
}
const top: number[] = []; // slot indices, best first
for (let i = 0; i < cap; i++) {
  if (lenArr[i] === 0) continue;
  let pos = top.length;
  for (let j = 0; j < top.length; j++) {
    if (better(i, top[j])) { pos = j; break; }
  }
  if (pos < 10) {
    top.splice(pos, 0, i);
    if (top.length > 10) top.length = 10;
  }
}

let out = '';
for (let i = 0; i < top.length; i++) {
  const s = top[i];
  out += buf.toString('latin1', offArr[s], offArr[s] + lenArr[s]) + ' ' + cntArr[s] + '\n';
}
fs.writeFileSync(outPath, out);
