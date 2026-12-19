# DATA-CARD · CoolerCheck · hw-19a-c1ox9l

- Dataset: Roboflow 100 `roboflow-100/soda-bottles` v4 (YOLO format · CC BY 4.0)
- Used: Training Set 1547 images · Validation Set 486 images · Test Set deleted right after download (never used)
- Class names in the download: ['coca-cola', 'fanta', 'sprite'] → re-indexed by name to 0 `coca-cola` · 1 `fanta` · 2 `sprite`
- Seed 1606438874 · `split.json` lists `id` (file stem) + sha256 of every image

| split | images | cola | fanta | sprite | mean bottles/img | max | OK | WARN | ALERT | INVALID |
|---|---|---|---|---|---|---|---|---|---|---|
| train | 1547 | 14556 | 13535 | 14665 | 27.64 | 41 | 1253 | 191 | 103 | 0 |
| val | 486 | 3144 | 2993 | 3207 | 19.23 | 39 | 217 | 120 | 149 | 0 |

Status columns apply R1–R4 + G7 to the ground-truth counts of each image.
