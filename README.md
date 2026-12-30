# Cogito LCA

A standalone life cycle assessment program with its own database, its own calculation engine and an AI assistant. openLCA does not need to be installed. 中文界面可在「设置」中切换。

## Run

- **Windows app:** unpack the ZIP and start `Cogito LCA.exe`. The build is not signed, so Windows may show a warning.
- **From source:** Node.js 22.13 or later, `npm install`, then `npm run desktop`, or `npm start` for a browser window.
- **Installer:** `npm run dist` on Windows.

Databases are single SQLite files in the app's data folder (`COGITO_LCA_DATA` overrides it).

## What it does

- Edit flows, processes, parameters and product systems. Amounts can be formulas. Every saved change can be undone in the history.
- Calculate with losses and loops, waste treatment, credits, and physical, economic or causal allocation. Results show contributions by process and flow, the supply chain, a network and the inventory.
- Compare scenarios, vary parameters, run Monte Carlo simulations, export CSV.
- Import and export openLCA 2 JSON-LD, copy from a running openLCA 2 over IPC, and compare a result with openLCA.
- Assistant: uses Claude Code or Codex with your own account. It can search, calculate and explain. It can only propose changes, and nothing is saved until you confirm. Numbers it supplies itself are marked as estimates.

## What came from Cogito

`src/bridge/openlca.mjs`, `olca-browser.mjs`, `olca-model.mjs` (openLCA IPC) and `src/ai/cli-runner.mjs` (finding and starting command-line tools) are copied, with one import path changed. The database, engine, interface and assistant tools are new, because the Cogito component is a client for openLCA and holds no engine or data. The interface follows Cogito's colours. Cogito itself is unchanged.

## Layout

`src/core` database, formulas, solver, engine, proposals · `src/bridge` openLCA IPC · `src/ai` assistant and its tools · `web` interface (`motion.js` holds all animation; it follows the system setting for reduced motion) · `desktop` Electron window

## Tests

`npm test` runs the engine and service tests. `node test/ui.mjs <folder>` drives the interface with Playwright and a stand-in for Claude Code. `test/parity` compares random networks with GreenDelta's `olca-core` 2.6.2 (Java 21): `node test/parity/make.mjs <folder> <seed>`, then run `Parity <folder>` with the library on the class path.

## Not supported yet

ecoSpold and ILCD files (convert them in openLCA 2), openLCA 1 packages, library packages without process data, sub-systems and results as providers, costs, social indicators, data quality, normalisation and weighting.

Check the licence of a database before letting the assistant read it. MIT licence. openLCA is a product of GreenDelta, and this program is not affiliated with it.
