# Mobile Performance Budgets (`MOBILE-BUDGET.md`)

Target test profile: **Mid-range Android (Pixel 5) & iPhone 12**, **Slow 4G** (`1.6 Mbps` down / `750 Kbps` up, `150 ms` RTT), **4× CPU throttle**.

Run via:
```bash
npm run perf
```

## Enforced Budgets (Fail CI / `npm run perf` if exceeded)

| Metric | Budget | Scope |
| --- | --- | --- |
| Largest Contentful Paint (**LCP**) | `≤ 2,500 ms` | Landing `/` & Client Dashboard |
| Interaction to Next Paint (**INP**) | `≤ 200 ms` | Real tap/click interactions |
| Cumulative Layout Shift (**CLS**) | `≤ 0.05` | Landing `/` & Client Dashboard |
| Total Blocking Time (**TBT**) | `≤ 200 ms` | Mobile Lighthouse (Slow 4G, 4× CPU) |
| First-load JavaScript (gzip) | `≤ 120 KB` | Landing `/` (including third-party JS) |
| Landing total transfer | `≤ 600 KB` | Landing `/` excluding poster image |
| Scripted scroll frame rate | `≥ 55 fps` | Measured via Chromium trace / frame deltas |
| Lighthouse Mobile Performance | `≥ 90` | Mobile CI run |
| Lighthouse Mobile Accessibility | `≥ 95` | Mobile CI run |
