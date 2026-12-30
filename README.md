# Cogito LCA

A standalone life cycle assessment program with its own database, its own calculation engine and an AI assistant. openLCA does not need to be installed. 中文界面可在「设置」中切换。

## Run

- **Windows app:** unpack the ZIP and start `Cogito LCA.exe`. The build is not signed, so Windows may show a warning.
- **From source:** Node.js 22.13 or later, `npm install`, `npm run converter` (once, for the file formats below), then `npm run desktop`, or `npm start` for a browser window.
- **Installer:** `npm run dist` on Windows.

Databases are single SQLite files in the app's data folder (`COGITO_LCA_DATA` overrides it).

## What it does

- Edit flows, processes, parameters and product systems. Amounts can be formulas. Every saved change can be undone in the history.
- Calculate with losses and loops, waste treatment, credits, and physical, economic or causal allocation. Results show contributions by process and flow, the supply chain, a network and the inventory.
- Compare scenarios, vary parameters, run Monte Carlo simulations, export CSV.
- Open and write the files of other LCA programs, see below. Copy from a running openLCA 2 over IPC, and compare a result with openLCA.
- Assistant: uses Claude Code or Codex with your own account. It can search, calculate and explain. It can only propose changes, and nothing is saved until you confirm. Numbers it supplies itself are marked as estimates.

## File formats

Open files from the start screen, with "Import / export", or by dropping them on the window. They become a database of their own or are added to the open one.

| Format | Open | Write | Remarks |
|---|---|---|---|
| openLCA database (`.zolca`) | yes | yes | tested with openLCA 1.11, 2.0, 2.4, 2.5 and 2.7. Backups that depend on an openLCA library are refused, because they do not contain its data |
| openLCA JSON-LD (`.zip`) | yes | yes | |
| ecoSpold 2 (`.spold`, `.zip`, `.7z`) | yes | no | |
| ecoSpold 1 (`.xml`, `.zip`) | yes | yes | |
| ILCD (`.zip`, `.xml`) | yes | yes | |
| SimaPro CSV | yes | yes | |
| Excel process files (`.xlsx`) | yes | yes | in the layout of openLCA |

The files are read and written by GreenDelta's open-source `olca-io` 2.7.1, so data arrive as they do in openLCA. It runs in `converter`, a separate Java program with its own small runtime (licences in `converter/NOTICE.txt`). Data sets that cannot be read are counted and shown. If a default allocation factor is missing, the product carries the full burden as in openLCA, with a warning.

## What came from Cogito

`src/bridge/openlca.mjs`, `olca-browser.mjs`, `olca-model.mjs` (openLCA IPC) and `src/ai/cli-runner.mjs` (finding and starting command-line tools) are copied, with one import path changed. The database, engine, interface and assistant tools are new, because the Cogito component is a client for openLCA and holds no engine or data. The interface follows Cogito's colours. Cogito itself is unchanged.

## Layout

`src/core` database, formulas, solver, engine, proposals · `src/files` reading and writing files · `converter` the Java converter and its build script · `src/bridge` openLCA IPC · `src/ai` assistant and its tools · `web` interface (`motion.js` holds all animation; it follows the system setting for reduced motion) · `desktop` Electron window

## Tests

`npm test` runs the engine and service tests. `node test/ui.mjs <folder>` drives the interface with Playwright and a stand-in for Claude Code. `test/parity` compares random networks with GreenDelta's `olca-core` 2.6.2 (Java 21): `node test/parity/make.mjs <folder> <seed>`, then run `Parity <folder>` with the library on the class path. `test/formats` does the same for every file format: `Formats <folder> src/core/reference.json` writes the network with GreenDelta's exporters and records openLCA's totals (Java 25, `olca-io` 2.7.1), and `node test/formats/compare.mjs <folder>` opens the files here and compares. `node test/ui-files.mjs <folder> <output>` opens them through the interface. All test data are generated.

## Not supported yet

openLCA library packages, flow mapping files, map shapes (GeoJSON, KML), sub-systems and results as providers, costs, social indicators, data quality, normalisation and weighting.

Check the licence of a database before letting the assistant read it. MIT licence. openLCA is a product of GreenDelta, and this program is not affiliated with it.
