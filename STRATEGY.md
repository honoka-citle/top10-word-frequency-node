# Strategy

The hidden tests are 0.8–4 MB of text with at most about 430k words,
so the game is shaving milliseconds off one pass over the input plus
Node's own startup. Variants were benchmarked in-process (best of 7)
against synthetic replicas of the hidden-test shapes described in the
kit: a 1–2-letter flood, a 38,400-way tie, 88k distinct words, prose
-like frequencies, seven distinct short words, long shared-prefix
words, and the public practice test. Totals over those seven inputs
on the build VM:

- regex split + `Map` counting (the reference shape): ~201 ms
- split + direct-index short words + `Map`: ~178 ms
- manual scan + short array + `Map` for long words: ~140 ms
- manual scan + short array + own span table: ~99 ms (shipped)

## Counting

- The file is read once as latin1: one byte per char, no UTF-8
  decoding work.
- A single manual scan walks the text with `charCodeAt`. Splitting
  with a regex first turned out to cost more than the scan itself,
  and the scan allocates no word strings at all.
- Words up to four letters are packed base-27 into an integer key
  and counted in an `Int32Array`. Two hidden tests are dominated by
  1–3 letter words (254k words over 702 distinct; 430k over 7), where
  every increment is a plain array access. Seen keys are recorded on
  first sight so selection never scans the whole array.
- Longer words go into an open-addressing table keyed by
  (start, length) spans into the text. The FNV-1a hash is updated
  during the scan, so hashing costs one `imul` per letter already
  being visited; on a hash hit the spans are compared byte for byte,
  which makes the planted hash-collision pairs (equal under FNV,
  djb2, sdbm, MurmurHash3 and friends) and the word `constructor`
  count correctly. Capacity is sized from the input length and
  doubles if distinct words outgrow the guess. Counts are 32-bit
  integers in a typed array, exact past the largest hidden count of
  131,074. Compared with a `Map`, this avoids allocating and hashing
  a sliced string for every long-word occurrence — the single
  biggest win on prose-like and many-distinct inputs.

## Selection

No full sort of the distinct words (up to 88k, and one test ties
38,400 words at the same count). Each distinct word is offered to a
ten-slot array kept sorted by count descending, then word ascending;
once full, almost every offer is rejected by one count comparison
against the tenth slot, the word comparison runs only on an exact
count tie, and word strings are materialised (decoded from the
packed key, or sliced from the text) only for candidates whose count
can still matter.

## Startup

Only `node:fs` is imported, paths are joined by string concatenation,
and there is no other top-level work, keeping the fixed cost beside
the null-entry control as small as possible. The entry was verified
against all four public examples and against a naive reference on
generated cases covering ties at tenth place, `constructor`, mixed
whitespace, 3,000-letter shared-prefix words, counts past 131,000,
table growth, and repeated-run determinism.
