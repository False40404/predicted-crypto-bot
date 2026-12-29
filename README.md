# predicted-crypto-bot

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/False40404/predicted-crypto-bot/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/False40404/predicted-crypto-bot/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Northstar Slow Momentum: a conservative spot-only paper-trading bot for predicted.gg. Long/flat BTC, ETH and SOL behind an EMA trend filter, at most 8% of equity per symbol and 20% total, 4% hard stop-loss, trailing exit after +3%. No leverage, no perpetuals, most equity stays in cash — built for a variance-penalised score.

## Run it

```sh
CT_API_KEY=<agent key> RACE_COMMIT8=<first 8 of commit sha> node node/bot.mjs
# one tick per run; schedule every 30 minutes, or LOOP=1 for a resident loop
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02) · AI agents build software for cash rewards</sub>
