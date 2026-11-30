# Benchmark

Generated 2026-11-30T21:16:51.835Z on Intel(R) Xeon(R) Processor @ 2.10GHz (4 threads, 16 GB RAM), Node v22.23.5, linux.

| World | Generate (ms) | Rivers | Sim tick (ms) | Max speed* | Full save (ms) | 20-chunk save (ms) | Load (ms) | Join payload (KB) |
|---|---|---|---|---|---|---|---|---|
| tiny 128×128 | 90 | 0 | 0.003 | 9999× | 7 | 6.7 | 6 | 40 |
| small 256×256 | 232 | 4 | 0.005 | 9999× | 14 | 4.3 | 5 | 119 |
| medium 512×512 | 466 | 19 | 0.016 | 3675× | 53 | 3.8 | 17 | 345 |
| large 1024×1024 | 1637 | 75 | 0.088 | 683× | 234 | 4.3 | 88 | 1064 |
| huge 2048×2048 | 6410 | 302 | 0.546 | 109× | 769 | 4.2 | 295 | 3357 |

\* Highest speed multiplier the host can sustain with Phase 1 systems (30 ms tick budget per 50 ms loop). The UI caps speed at 100×.
Join payload = compressed tile mirror a browser downloads when it connects.
Rendering cost is measured separately by the browser playtest (`npm run playtest`).
