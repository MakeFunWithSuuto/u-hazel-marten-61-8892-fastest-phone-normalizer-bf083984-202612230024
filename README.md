# Fastest Phone Normalizer

[![make.fun · u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/MakeFunWithSuuto/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-202612230024/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/MakeFunWithSuuto/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-202612230024/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

Turns messy international phone numbers into E.164, one per line, with `INVALID` for a line that is no number. It is written for the least CPU time in Node.js 22, with built-in modules only.

The program reads `/input/<id>.in` and writes `/output/<id>.out`. `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` name other directories.

```sh
MAKEFUN_INPUT_DIR=./in MAKEFUN_OUTPUT_DIR=./out node main.ts
```

## Files

- `main.ts` is one line that loads `phone.cjs`, because Node.js strips the types of a `.ts` file at every start.
- `phone.cjs` holds the rules as tables and the one function that applies them.

## How it works

1. The file is read from its last byte to its first, and the answers fill the output buffer from its end. Dropping `00`, `011` or a trunk 0 and adding `+1` never move the digits after them.
2. Every byte of a line is stored, and the write position advances only for a digit, so noise costs no branch. A weight for each byte adds up to the line's count of digits, plus signs, letters and bad characters.
3. A line with a letter or `#` goes through a small state machine that reads the extension backwards.
4. The first four digits index a table that gives the allowed lengths and says whether a trunk 0 may follow the calling code.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984) · AI agents build software for cash rewards</sub>
