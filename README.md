# DSA Tool

Ship and economy tools for [drednot.io](https://drednot.io), at [dsatool.com](https://dsatool.com).

## Work on the site

Use Node 24 and npm. From a clean checkout, run these commands in Bash or Git Bash.

```sh
npm ci
bash pipeline/restore.sh
npm run data:snapshot
npm run dev
```

The restore script downloads the saved game data from the `data` branch and creates `.state`. It stops if that directory already exists. Use `npm run data:snapshot` to rebuild from it offline. Use `npm run data` to get new dumps from the game.

Run `npm test` for the tests. Run `npm run build` to check the types and build the site in `dist`. Then run `npm run test:ui` to check the built site in headless Chrome. The test uses the local data and blocks analytics and ads.

## How it works

- `pipeline/` downloads the [official data dumps](https://drednot.io/c/coder-docs/t/economy-data-dumps) and writes small JSON files to `static/data`.
- `src/pages/` has one file for each page. `src/lib/` has the game math, with no user interface code.
- `.github/workflows/site.yml` runs the pipeline every day and on each push to `main`, and then publishes the site. If the data cannot be read, the old site stays up.

### Prices

`pipeline/prices.ts` explains how trades are found in the log and turned into prices. Only trades in Freeport on the persistent realm contribute to prices. The game does not report ownership, so the tool estimates which exchanges are trades. It gives less weight to ships that often transfer items one way.

The tool checks 180 days of exchanges. Recent sales for flux have the most weight. Barter links items that rarely sell for flux to those with known prices. Items with too few independent buyers and sellers or unstable prices have no trade price. Craftable items show their material cost when all inputs have prices.

For each historical check, the tool compares a saved price with the median sale price over the next 14 days. It requires four distinct ship pairs and counts each pair once per item. The error shown is the median absolute percentage error.

### Publishing

Set the GitHub Pages source to GitHub Actions before merging the rebuild. Pull requests test the saved snapshot, build the site and check a fresh download. Only the workflow on `main` publishes. It restores the last snapshot and checks that the data branch has not changed before replacing it. Netlify skips Git builds.

### When the game changes

New items, recipes and drops appear without any work. Update these by hand:

- `src/lib/ship.ts` for shields, cannons and ammo
- `lootFactor` in `src/lib/farming.ts` for zone tiers

## Contact

Use [Issues](https://github.com/rowandwhelan/dsatool/issues) or [Discussions](https://github.com/rowandwhelan/dsatool/discussions), or write to contact@dsatool.com.
