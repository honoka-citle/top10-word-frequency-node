// Fastest Top-10 Word Frequency Sprint in Node — make.fun entry.
//
// Reads the single .in file from the input directory, counts lowercase
// words, and writes the ten most frequent (count descending, ties in
// ascending byte order) to the matching .out file.
//
// Speed notes (measured against synthetic replicas of the hidden-test
// shapes; see STRATEGY.md):
// - One manual pass over the latin1 text: no regex split, no word
//   string is allocated while counting.
// - Words up to four letters are counted in a direct-index typed
//   array keyed by their base-27 packing.
// - Longer words go into an open-addressing table over (start, length)
//   spans, hashed incrementally during the scan (FNV-1a) and compared
//   byte for byte on a hash hit, so hash-colliding words and
//   "constructor" are counted correctly.
// - The top ten are selected by insertion into a tiny sorted array;
//   almost every distinct word is rejected by one count comparison,
//   and word strings are materialised only for candidates.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let inName = "";
for (const name of readdirSync(inDir)) {
  if (name.endsWith(".in")) {
    inName = name;
    break;
  }
}

const text = readFileSync(inDir + "/" + inName, "latin1");
const n = text.length;

// Short words (1-4 letters): key = 1, then key = key * 27 + letter,
// landing below 2 * 27^4. Seen keys are listed for selection.
const shortCounts = new Int32Array(2 * 27 * 27 * 27 * 27);
const shortSeen: number[] = [];

// Long words: open-addressing table, capacity sized from the input so
// the load stays low; it doubles if distinct words outgrow the guess.
let cap = 1 << 15;
while (cap < n / 8 && cap < (1 << 18)) cap <<= 1;
let mask = cap - 1;
let hashes = new Int32Array(cap);
let starts = new Int32Array(cap);
let lens = new Int32Array(cap);
let counts = new Int32Array(cap);
let used = 0;
const entries: number[] = []; // occupied slots, insertion order

let i = 0;
while (i < n) {
  let code = text.charCodeAt(i);
  if (code < 97 || code > 122) {
    i++;
    continue;
  }
  const start = i;
  let key = 1;
  let len = 0;
  let h = 0x811c9dc5 | 0;
  while (i < n) {
    code = text.charCodeAt(i);
    if (code < 97 || code > 122) break;
    if (len < 4) key = key * 27 + (code - 96);
    h = Math.imul(h ^ code, 0x01000193);
    len++;
    i++;
  }
  if (len <= 4) {
    if (shortCounts[key] === 0) shortSeen.push(key);
    shortCounts[key]++;
    continue;
  }
  if (used * 2 > cap) {
    const oldHashes = hashes;
    const oldStarts = starts;
    const oldLens = lens;
    const oldCounts = counts;
    cap <<= 1;
    mask = cap - 1;
    hashes = new Int32Array(cap);
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    entries.length = 0;
    for (let s = 0; s < oldHashes.length; s++) {
      if (oldCounts[s] === 0) continue;
      let slot = oldHashes[s] & mask;
      while (counts[slot] !== 0) slot = (slot + 1) & mask;
      hashes[slot] = oldHashes[s];
      starts[slot] = oldStarts[s];
      lens[slot] = oldLens[s];
      counts[slot] = oldCounts[s];
      entries.push(slot);
    }
  }
  let slot = h & mask;
  for (;;) {
    const c = counts[slot];
    if (c === 0) {
      hashes[slot] = h;
      starts[slot] = start;
      lens[slot] = len;
      counts[slot] = 1;
      entries.push(slot);
      used++;
      break;
    }
    if (hashes[slot] === h && lens[slot] === len) {
      const s0 = starts[slot];
      let same = true;
      for (let j = 0; j < len; j++) {
        if (text.charCodeAt(s0 + j) !== text.charCodeAt(start + j)) {
          same = false;
          break;
        }
      }
      if (same) {
        counts[slot] = c + 1;
        break;
      }
    }
    slot = (slot + 1) & mask;
  }
}

// Best ten so far, sorted by count descending then word ascending.
const bestCount: number[] = [];
const bestWord: string[] = [];

function consider(count: number, word: string): void {
  const filled = bestCount.length;
  if (filled === 10) {
    const lastCount = bestCount[9];
    if (count < lastCount) return;
    if (count === lastCount && word >= bestWord[9]) return;
  }
  let pos = filled < 10 ? filled : 9;
  while (pos > 0) {
    const prevCount = bestCount[pos - 1];
    if (prevCount > count) break;
    if (prevCount === count && bestWord[pos - 1] < word) break;
    bestCount[pos] = prevCount;
    bestWord[pos] = bestWord[pos - 1];
    pos--;
  }
  bestCount[pos] = count;
  bestWord[pos] = word;
}

for (let s = 0; s < shortSeen.length; s++) {
  const key = shortSeen[s];
  const count = shortCounts[key];
  if (bestCount.length === 10 && count < bestCount[9]) continue;
  let k = key;
  let word = "";
  while (k > 1) {
    const digit = k % 27;
    word = String.fromCharCode(96 + digit) + word;
    k = (k - digit) / 27;
  }
  consider(count, word);
}

for (let s = 0; s < entries.length; s++) {
  const slot = entries[s];
  const count = counts[slot];
  if (bestCount.length === 10 && count < bestCount[9]) continue;
  consider(count, text.slice(starts[slot], starts[slot] + lens[slot]));
}

let out = "";
for (let s = 0; s < bestCount.length; s++) {
  out += bestWord[s] + " " + bestCount[s] + "\n";
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + "/" + inName.slice(0, -3) + ".out", out);
