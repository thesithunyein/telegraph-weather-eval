# Shortcut check with Telegraph's own dataset gate

The [Telegraph adapter kit](https://github.com/telegraphprotocol/telegraph-wasm-baseline) (commit 702b82c) includes a dataset gate (`python -m float_runtime.train_adapter --check-data`). It refuses preference data that a shortcut can solve: "pick the longer answer", reused wrong answers, train/test leakage, or a bag-of-words tell that works without reading the question.

Version 1 of this material (the answers as first uploaded) **failed** the gate. The facts were right (see AUDIT.md), but the wrong answers were shorter and had their own style. `rebalance.mjs` rewrites every good/bad pair from the same sentence pattern, so the worse answer differs only in a fact: a wrong value, a wrong conversion, the wrong place or time window, or a wrong verdict. Prompts, truths and sources are unchanged.

## Before (version 1, 985 pairs)
```
dataset gate: FAIL (985 pairs)
  unique negatives    75.7%
  largest single neg  6.6%
  length shortcut     88.2%
  held-out leak       29.2%
  surface probe       99.8%  (50% = no tell)
  mean length         chosen 109 / rejected 80 characters
  with a reference    100.0% of pairs
  reference overlap   98.4%  (50% = the reference tells nothing)
  better == reference 0.0% of pairs
  x only 746 unique 'rejected' answers in 985 pairs (75.7% < 80%): the model can memorise them
  x one 'rejected' answer is reused in 65/985 pairs (6.6% > 2%): 'It did not verify, because any temperature miss on a two-day forecast counts as a failure.'
  x 'pick the longer answer' scores 88.2% (> 65%): match the length of the negatives to the positives
  x 29.3% of held-out negatives also appear in training (> 10%): the evaluation would measure memory, not judgement
  x a bag-of-words probe tells chosen from rejected at 99.8% (> 65%) without seeing the prompt: the negatives share a surface style the model will learn instead of the task
  ! a word-overlap rule that picks the answer closest to the reference is right on 98.4% of pairs (> 90%): the model may learn to copy the reference instead of judging. Add pairs whose better answer is worded differently, or whose worse answer repeats the reference's words
```

## After (`out/fixed-rows.jsonl`, 985 pairs)
```
dataset gate: PASS (985 pairs)
  unique negatives    100.0%
  largest single neg  0.1%
  length shortcut     53.7%
  held-out leak       0.0%
  surface probe       59.1%  (50% = no tell)
  mean length         chosen 101 / rejected 101 characters
  with a reference    100.0% of pairs
  reference overlap   93.8%  (50% = the reference tells nothing)
  better == reference 0.0% of pairs
  ! a word-overlap rule that picks the answer closest to the reference is right on 93.8% of pairs (> 90%): the model may learn to copy the reference instead of judging. Add pairs whose better answer is worded differently, or whose worse answer repeats the reference's words
```

The remaining warning is expected for this task: the better answer states the reference's values, which is what verifying a forecast means. It is a warning, not a failure.

Reproduce: `node rebalance.mjs`, then run the gate command above on `out/fixed-rows.jsonl` in the adapter kit.
