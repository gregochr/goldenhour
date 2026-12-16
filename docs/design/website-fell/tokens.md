| Old token | Old value | New token | Dark | Light | Role | Dark: bg / panel / surface / chip | Light: bg / panel / surface / chip |
|---|---|---|---|---|---|---|---|
| `--ground` | `#181210` | `--bg` | `#0E141B` | `#F2F5F8` | page ground | — | — |
| `--ground-2` | `#1E1712` | `--panel` | `#121A22` | `#E9EEF3` | story band, table heads, guide notes | — | — |
| `--card` | `#221A15` | `--surface` | `#172029` | `#FFFFFF` | cards, pricing, screenshot plates | — | — |
| `--card-2` | `#2A2019` | `--chip` | `#1F2A36` | `#E5EAF0` | Pro pill, secondary button, contents chips, inline UI names | — | — |
| `--ink` | `#F2E7D3` | `--ink` | `#EDF2F7` | `#132030` | headings, emphasis | 16.43 / 15.58 / 14.62 / 12.92 | 15.03 / 14.09 / 16.45 / 13.59 |
| `--ink-soft (66%)` | `rgba(242,231,211,.66)` | `--ink-2` | `#A9B6C5` | `#4A5A6D` | body copy, labels, table heads | 8.98 / 8.51 / 7.99 / 7.06 | 6.45 / 6.05 / 7.06 / 5.84 |
| `--ink-dim (42%)` | `rgba(242,231,211,.42)` | `--ink-3` | `#93A1B2` | `#5A697B` | captions, quiet metadata (now opaque; 42% failed AA) | 7.03 / 6.67 / 6.26 / 5.53 | 5.13 / 4.81 / 5.61 / 4.64 |
| `--rule` | `#3A2C23` | `--line` | `#26323F` | `#D6DDE5` | hairlines (decorative) | — | — |
| `--rule-2` | `#4A3A2E` | `--line-2` | `#33414F` | `#C3CCD6` | stronger hairlines, hover fills (decorative) | — | — |
| `(new)` |  | `--edge` | `#64768B` | `#6F8095` | search field border (a UI boundary) | 3.97 / 3.77 / 3.53 / 3.12 | 3.69 / 3.46 / 4.04 / 3.34 |
| `--brand / --bone` | `#F2E7D3` | `--on` | `#EDF2F7` | `#132030` | primary button fill, current-section marks | 16.43 / 15.58 / 14.62 / 12.92 | 15.03 / 14.09 / 16.45 / 13.59 |
| `(text on --brand)` | `#181210` | `--on-ink` | `#0E141B` | `#FFFFFF` | primary button text | 16.43 on --on | 16.45 on --on |
| `--brand-hi` | `#FBF4E6` | `--on-hover` | `#FFFFFF` | `#26364A` | hover | — | — |
| `(outline was --brand)` |  | `--focus` | `#8DB4FF` | `#2A64D6` | 3 px focus ring, 2 px offset | 8.91 / 8.44 / 7.93 / 7.00 | 4.93 / 4.62 / 5.40 / 4.46 |
| `--coral` | `#E8593F` | `(retired)` |  |  | lockup kicker is now ink-2; no coral anywhere | — | — |
| `--go` | `#8AAE72` | `--worth` | `#FFB35C` | `#A14A0A` | "Worth it" chip text (on its wash) | 8.14 / 7.64 / 7.10 / 6.23 | 5.11 / 4.82 / 5.55 / 4.66 |
| `--maybe` | `#E0A542` | `--maybe` | `#C8D1DC` | `#4A5A6D` | "Maybe" chip text (on chip): neutral, not warm | 9.43 on chip | 5.84 on chip |
| `--poor (verdict)` | `#C8452F` | `--standdown` | `#A9B6C5` | `#4A5A6D` | "Poor" chip: ink-2 on a hatch, no red | 8.98 / 8.51 / 7.99 / 7.06 | 6.45 / 6.05 / 7.06 / 5.84 |
| `--poor (callout.warn)` | `#C8452F` | `--danger` | `#FF7B72` | `#B3261E` | legal-page warning box label | 7.34 / 6.96 / 6.53 / 5.77 | 5.97 / 5.60 / 6.54 / 5.40 |

Old --ink-dim on old ground measured 3.55:1 (fails 4.5); old --ink-soft 7.09:1.
