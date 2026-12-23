# A Cat Secretly Running a Christmas Bakery

[![make.fun](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf?utm_source=github&utm_medium=readme&utm_campaign=u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![rank](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/cholick0/cat-christmas-bakery-secret/rank.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)
[![reward](https://make.fun/badge/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf/cholick0/cat-christmas-bakery-secret/reward.svg)](https://make.fun/bounty/u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf?utm_source=github&utm_medium=readme&utm_campaign=u-kiencx-a-cat-secretly-running-a-christmas-bakery-6a7331bf)

Entry for the make.fun picture bounty "A Cat Secretly Running a Christmas
Bakery". One original 1024×1024 picture: an orange tabby in a baker's hat and
apron, caught mid-shift behind the counter of a cosy Christmas bakery at
night — a tray of gingerbread folk in one paw, a wooden spoon in the other,
the brick oven roaring, flour and paw prints across the counter, snow falling
outside the window, and the CLOSED sign flipped while nobody is around.

`main.ts` is a deterministic, Node-stdlib-only SDF cartoon renderer: shapes
are painted back-to-front with anti-aliased edges and the PNG is encoded with
`zlib`. No external assets, fonts, network, randomness, or clock — every run
produces byte-identical output.

## Run

```sh
node main.ts            # writes /output/entry.png
OUTPUT_DIR=./out node main.ts
```

Requires Node 22+ (runs the TypeScript directly).
