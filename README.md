# DSA Tool

Ship and economy tools for [drednot.io](https://drednot.io), at [dsatool.com](https://dsatool.com).

## Work on the site

You need Node 22.12 or later.

```sh
npm install
npm run data   # downloads game data (the first run gets about 200 MB)
npm run dev
```

`npm test` runs the tests. `npm run build` checks the types and writes the site to `dist`.

To skip the large first download, get the data that the daily job keeps:

```sh
git fetch origin data
mkdir .state
git archive FETCH_HEAD | tar -x -C .state
```

To rebuild without the network, set `DSA_DAY` to a day that `.state` already has, such as `2026-12-26`, and `DSA_DUMP_DIR` to a folder with `item_schema.json` and `bot_drops.txt`.

## How it works

- `pipeline/` downloads the [official data dumps](https://drednot.io/c/coder-docs/t/economy-data-dumps) and writes small JSON files to `static/data`.
- `src/pages/` has one file for each page. `src/lib/` has the game math, with no user interface code.
- `.github/workflows/site.yml` runs the pipeline every day and on each push to `main`, and then publishes the site. If the data cannot be read, the old site stays up.

### Prices

`pipeline/prices.ts` explains how trades are found in the log and turned into prices. Trades on the Ephemeral realm are not used.

### When the game changes

New items, recipes and drops appear without any work. Update these by hand:

- `src/lib/ship.ts` for shields, cannons and ammo
- `lootFactor` in `src/lib/farming.ts` for zone tiers

## Contact

Use [Issues](https://github.com/rowandwhelan/dsatool/issues) or [Discussions](https://github.com/rowandwhelan/dsatool/discussions), or write to contact@dsatool.com.
