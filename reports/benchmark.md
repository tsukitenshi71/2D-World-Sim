# Benchmark (layered block world)

2026-12-01T01:59:07.383Z · Intel(R) Xeon(R) Processor @ 2.10GHz (4 threads, 16 GB) · Node v22.23.5

| World | Generate (ms) | Physics step, 16 players (ms) | First save (ms) | Load (ms) | Tile memory (MB) |
|---|---|---|---|---|---|
| tiny 128×128×4 | 82 | 0.023 | 10 | 7 | 0.4 |
| small 256×256×4 | 269 | 0.002 | 26 | 7 | 1.5 |
| medium 512×512×4 | 614 | 0.003 | 94 | 30 | 6.0 |
| large 1024×1024×4 | 2282 | 0.003 | 331 | 99 | 24.0 |

Physics runs at 30 Hz, so the budget is 33 ms per step. Rendering cost is measured by the browser playtest.
