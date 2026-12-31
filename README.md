# Cogito LCA

A standalone life cycle assessment program with its own database, its own calculation engine and an AI assistant. openLCA does not need to be installed. 中文界面可在「设置」中切换。

## Run

- **Windows app:** run `Cogito-LCA-…-setup-unsigned.exe` and choose the folder. The setup is not signed, so Windows shows a warning. A newer setup updates the program in its folder. Removing it keeps your databases, backups and settings.
- **From source:** Node.js 22.13 or later, `npm install`, `npm run converter` (once, for the file formats below), then `npm run desktop`, or `npm start` for a browser window.
- **Installer:** `npm run dist` on Windows, or on Linux with Wine (32 and 64 bit).

Databases are single SQLite files in the app's data folder (`COGITO_LCA_DATA` overrides it).

Manuals: [moving from openLCA](docs/en/moving-from-openlca.md), [backup and restore](docs/en/backup-and-restore.md), [methods and validation](docs/en/methods-and-validation.md) · 手册：[从 openLCA 迁移](docs/zh/moving-from-openlca.md)、[备份与恢复](docs/zh/backup-and-restore.md)、[方法与验证](docs/zh/methods-and-validation.md)

## What it does

- Edit every kind of data openLCA has for a model: units, flow properties, flows, processes with documentation, reviews, prices, data quality, uncertainty, social aspects and allocation factors, impact methods with factors, normalisation and weighting, sources with files, actors, locations, currencies, parameters and product systems. Copy data sets, tag them, move folders, and see where something is used.
- Import an inventory from Excel, CSV or a pasted table. Each row shows the flow and unit it was matched with. An amount in a foreign unit needs a factor, which is kept with the original value and the source, page and table.
- Amounts can be formulas. Every saved change can be undone in the history.
- Calculate with losses and loops, waste treatment, credits, and physical, economic or causal allocation. Product systems and stored results can supply other systems. Impact factors for single places are used when "Regionalised" is on. A method is optional.
- Build product systems as a diagram or a table, choose suppliers by rule or by hand, check the links, and group processes for the results. An input that is left out on purpose needs a reason, which every result shows. A system can have several parameter sets.
- Compare variants in a project: product, amount, allocation and parameters side by side, with results, costs, contributions, normalisation, weighting and single score. Save figures as SVG or PNG, tables as Excel, and the whole study as an HTML report.
- Record the result of a project and pass it on as one package. Others open it, calculate again and see every difference. Folders with licensed background data can be left out. The package is openLCA JSON-LD, but openLCA does not show the record, the report and the reasons for cut-offs.
- Results: impacts, normalised and weighted values with a single score, life cycle costs and added value, data quality, social indicators by risk level, and the inventory with the flows that a method does not cover. Each impact, cost or flow can be followed by process, place (with a map), process category, tag and analysis group, up the supply chain, and in a Sankey diagram with a cut-off.
- Compare scenarios and parameter sets, vary parameters one by one or over a range, and run Monte Carlo simulations of up to 100,000 runs with histograms, also for chosen processes.
- Export a result to CSV or Excel, its matrices to CSV, Excel, NumPy and MatLab, and diagrams to PNG and SVG. Save a result as a data set that other models can use.
- Open and write the files of other LCA programs, see below. Copy from a running openLCA 2 over IPC, and compare a result with openLCA.
- **Backups**: every changed database is copied once a day and before an import. A backup opens as a database of its own and never replaces the current one.
- **Research cases**: battery black mass, lithium carbonate from a salt lake and from spodumene, with element balances, regional water factors and two projects. All numbers are invented, and each variant matches openLCA's library and a calculation by hand.
- Assistant: uses Claude Code or Codex with your own account. It can search, calculate and explain. It can only propose changes, and nothing is saved until you confirm. Numbers it supplies itself are marked as estimates.
- **Factors for places** from a map (in an impact category): the numbers of a GeoJSON or KML map become parameters, a formula per flow turns them into factors, and each place gets the mean of the shapes it meets, by area. Places with their shapes are added under Import / export. Setups of openLCA can be opened and saved.
- **Environmental product declarations**: an EPD holds modules (A1 to D), the declared product, its rules, verification and dates. Each module takes the values of a stored result. A product system whose analysis groups are named after the modules becomes an EPD in one step, under "More exports" of its result. EPDs and results are read and written in all openLCA files, and an EPD goes to Excel in openLCA's layout. The page warns about missing values, results of another product and a date that has passed.
- **Element balances** (on a process or product system): does all lithium, nickel, cobalt and manganese that goes in come out again? Compositions come from contents, moisture, purity or a formula. Streams that go round inside are not counted, a change of stock is, and the recovery rate has its own numerator and denominator. What is not known is shown as not known.
- **Models from papers**: a PDF, text or table attached to a source is read in the window. The assistant sees only the pages you share. Each number it takes over carries its page, quote, original value and conversion, the program looks them up in the paper, and you check them line by line next to it. Scanned pages without text cannot be read.
- **Optimisation** (on a process or product system): chosen parameters vary within limits to reach up to five goals, such as climate change, costs or a formula of your own. Linear models are solved exactly (linear programming, branch and bound for whole numbers, or every combination), others are searched with NSGA-II, which may miss the very best. Investments become yearly costs with a discount rate, and prices of other years and currencies are converted. Every solution shown comes from the full calculation, and one can be saved as a scenario. The baseline is not touched.
- **Zotero**: take over references and PDFs from the Zotero 7 on this computer, open a page there, and find a file again that was moved. Zotero is only read. It must allow other programs on this computer (its Settings, Advanced).
- **Update a paper** (under Scenarios): finds numbers in a text that come from an older result and shows the new ones. Percentages and sums made from results are not found.
- **Tools** (in the bar on the left): Python scripts, SQL queries, a formula console and a log. Scripts and AI programs outside the window can use the open database, see below.

- **Whole databases** (Database in the bar on the left): copy, rename, group, compact, delete and back up databases. A new one can start with the complete openLCA flow list, which is downloaded from GreenDelta. Tables of all data and all parameters go to Excel. A check finds broken references, wrong units, failing formulas and other faults. Flows and suppliers can be replaced everywhere, also with openLCA flow mapping files, and every change shows a preview first. "Move a model" copies own processes and product systems into another database, such as one with a newer background database, finds their suppliers there and compares the results.
- **System dynamics models** (under Other data): stocks, flows and variables over time, with arrays and tables, drawn as a diagram. They set the amount and the parameters of product systems, and a run gives impacts and costs for every time step, with charts and an Excel file.
- **Compare** (under Database): what differs between two databases, field by field, and take over whole data sets or single fields.
- **Online data** (under Database): searches public servers that run soda4LCA, such as ÖKOBAUDAT, IBU, the International EPD System or the Life Cycle Data Network, and loads product declarations and LCA data with all they need. Servers that ask for it get a login, which ends with the app.
- **Team** (under Database): several people work on copies of one database, see below.
- **Search** (Ctrl+K) looks through every kind of data and lists what can be done, such as exporting the result of the page you came from or switching to dark colours. It finds actions in English and Chinese.

## File formats

Open files from the start screen, with "Import / export", or by dropping them on the window. They become a database of their own or are added to the open one.

| Format | Open | Write | Remarks |
|---|---|---|---|
| openLCA database (`.zolca`) | yes | yes | tested with openLCA 1.11, 2.0, 2.4, 2.5 and 2.7. A backup that depends on openLCA libraries is opened together with their packages |
| openLCA library (`.zip`) | yes | yes | becomes ordinary processes and methods. As openLCA defines them, libraries hold no formulas, parameters or product systems, and a flow that a process takes in and gives off counts with its net amount. Uncertainties of a library are not read. Encrypted libraries and libraries with total results only cannot be read. Writing a database of 25,000 processes takes about 8 minutes |
| openLCA JSON-LD (`.zip`) | yes | yes | |
| ecoSpold 2 (`.spold`, `.zip`, `.7z`) | yes | no | |
| ecoSpold 1 (`.xml`, `.zip`) | yes | yes | |
| ILCD (`.zip`, `.xml`) | yes | yes | with environmental product declarations |
| SimaPro CSV | yes | yes | |
| Excel process files (`.xlsx`) | yes | yes | in the layout of openLCA |
| openEPD (`.json`) | yes | yes | every value comes in; indicators the database does not know get a category of their own. Going out, a table shows which category becomes which indicator, and phosphorus (kg P) becomes phosphate (kg PO4) by molar mass |
| HSC Sim flow sheet (`.json`) | yes | no | becomes a process with one hour of operation. Newer versions of HSC Sim write openLCA and ecoSpold files, which open like any other |
| One Click LCA (`.xlsx`) | no | yes | from the page of a process. Emissions, by-products and transport have no place in this table; the app says how many were left out |
| XMILE (`.xmile`, `.stmx`, `.itmx`, `.xml`) | yes | yes | system dynamics models, with links to product systems in the way openLCA writes them. Integration is always Euler, as in openLCA |
| Places (`.geojson`, `.kml`) | yes | no | shapes for regional factors |

The files are read and written by GreenDelta's open-source `olca-io` 2.7.1, so data arrive as they do in openLCA. It runs in `converter`, a separate Java program with its own small runtime (licences in `converter/NOTICE.txt`). Data sets that cannot be read are counted and shown. Product systems that link their suppliers automatically get those links written into the file, because openLCA calculates nothing else.

## Same results as openLCA

The engine follows `olca-core` 2.7.1: signs of impact directions, regionalised factors as an option, allocation factors with formulas (a missing one counts as 1), open products in the inventory, sub-systems and stored results as suppliers, parameter sets, and the distributions of a Monte Carlo simulation, including those of impact factors. Formulas have the functions and the order of evaluation of openLCA, so `-2^2` is 4 and `2^3^2` is 64. Where openLCA goes on without a word, for example after a formula that cannot be read, this program does the same and shows a warning.

Known differences:

- A flow used both as input and as output, in a category without a direction: openLCA takes the sign from the use it reads first, this program from the category of the flow.
- Regionalised, with some processes or stored flows that have no place: openLCA can then drop the place of other processes, depending on their order. This program keeps it.
- Several possible suppliers and none chosen: openLCA takes any of them, this program one from the same place, with a warning.
- Analysis groups: shares follow the current source code of openLCA, which is exact. `olca-core` 2.7.1 still has an older approximate method.
- A process names a supplier that is gone: this program reports it and uses no other one.
- Factors from a map: openLCA leaves out shapes whose outline crosses itself without a word, so a place can get the default value although it lies on the map (for example the United States, Russia and Sudan in the country map of Natural Earth at 1:110 million). This program redraws such outlines and says so.
- Data quality is added up as in openLCA, where a part without a score lowers the average. This program therefore also shows which share of a value has a score.
- System dynamics models give the same values as openLCA's own library in 1,000 random models, apart from rounding that some of these models magnify. The app also accepts names in any script, reads one equation for a whole array where openLCA leaves some elements empty, and stops with an error where openLCA leaves an unknown array element empty. The models are part of `.zolca` files, but not of openLCA JSON-LD or of team repositories, because these formats have no place for them.

Every total has a status. `partial` means that the value is the one of openLCA but something is missing in it: a flow has factors only for other places, a chosen supplier is gone, or a formula cannot be read. The flows, places and processes are listed with it, on the screen, in the CSV file and for the assistant. `unavailable` and `failed` totals have no value. A flow that a method does not cover, or an input for which no supplier was ever chosen, gives a warning but no status.

A new product system fixes its suppliers when it is saved. Later changes in the database then do not alter its supply chain unnoticed. A chain of more than 200,000 links is not stored. Its fingerprint is, and a calculation says if the chain has changed. "Compare with openLCA" matches impact categories by ID and lists the settings of both sides, or "not verified" where openLCA does not tell.

## Work in a team

Everyone has a copy of the database and saves versions of it with a short description. The versions meet in a shared folder or on a Git server (such as the openLCA Collaboration Server, GitLab or GitHub, over https). No Git program is needed. Changes of others are shown before they are taken over. If two people changed different fields of one data set, both changes are kept. If they changed the same field, the program asks. A data set that someone deleted stays if something else still needs it. Every version can be looked at and restored, as a whole or for one data set.

The repository has the layout of openLCA's own `olca-git`, so openLCA users can work on it too (tested with olca-git 2.7.1 in both directions, but not with a running Collaboration Server). openLCA drops what it does not know, such as the source of a single value or the reason of a cut-off. This program keeps those fields when openLCA changes a data set. Data sets can be left out for good, for example a licensed background database that everyone has. The password for a server is kept until the program is closed and is not stored. Comments and reviews of the Collaboration Server, repositories with openLCA libraries inside, and ssh addresses are not supported.

## Scripts and other AI programs

Under Tools, Connections, the program can answer other programs on the same computer. This is off until you switch it on. It listens on `127.0.0.1` only and refuses requests from web pages. While it is on, every program on this computer can use it.

- **Scripts for openLCA** run without changes: the server knows all 69 functions of the openLCA package `olca-ipc`, on the same port 8080. Whether scripts may change data is a separate setting, and each change can be undone in the history.
- **Python** without any installation: `cogito_lca`, which is found by scripts started in the window. Scripts run with the Python of the computer and with your rights, so run only scripts you trust.
- **AI programs** connect by MCP, for example `claude mcp add --transport http cogito-lca http://127.0.0.1:8080/mcp` or `codex mcp add cogito-lca --url http://127.0.0.1:8080/mcp`. They can search, read and calculate. Changes are drafts that you confirm in the window.

- **Cogito**, the research client, has its own switch. It sends `POST /cogito/v1/<name>` with JSON: `info`, `systems`, `methods`, `parameters`, `calculate`, `runs`, `run`, `sources` and `preview`. `calculate` needs an ID in `request` and returns a saved result that never changes. The same ID again returns the same result, so a retry makes no double. `preview` says which numbers of a text are out of date. Neither the model nor a paper can be changed this way. The client itself does not use this yet.

Differences from the server of openLCA: the list of data sets that use another one is more complete. Values by tag inside a sub-system add up to the total. The parameters of a product system say if they are protected, where openLCA always says no. Python scripts written for openLCA's own editor call its Java classes and have to be rewritten.

## What came from Cogito

`src/bridge/openlca.mjs`, `olca-browser.mjs`, `olca-model.mjs` (openLCA IPC) and `src/ai/cli-runner.mjs` (finding and starting command-line tools) are copied, with one import path changed and calculation settings passed on to openLCA. The database, engine, interface and assistant tools are new, because the Cogito component is a client for openLCA and holds no engine or data. The interface follows Cogito's colours. Cogito itself is unchanged.

## Layout

`src/core` database, formulas, solver, engine, proposals · `src/files` reading and writing files · `converter` the Java converter and its build script · `src/bridge` openLCA IPC, connections for scripts, AI programs, Zotero and Cogito · `src/ai` assistant and its tools · `src/team` versions and repositories · `web` interface (`motion.js` holds all animation; it follows the system setting for reduced motion) · `desktop` Electron window

## Tests

`npm test` runs the engine and service tests, including recovery drills and the failure cases that must be refused. `node test/scale.mjs <folder> 60000` and `node test/speed.mjs <folder>` measure speed on 100,000 objects, `node test/handover.mjs <other installation>` passes the research cases on and recalculates them there, and `test/parity/cases.mjs` compares them with openLCA's library. `test/parity/hundred.mjs` does the same with 100 models in six groups, 80 of them also calculated by hand. `npx electron test/desktop/paper.mjs` reads a Latin and a Chinese PDF inside the desktop app, where the PDF reader behaves differently; run it before every release. `xvfb-run -a node test/desktop/restart.mjs` (Linux) ends the service behind the open window, which must go on with a new one and keep what is not saved yet. `node test/endurance.mjs <empty folder> 1` is a load test of one hour (or as many as you name): edits, calculations, imports, backups, idle time, sleep and sudden ends, with a check that nothing confirmed was lost. The computer must stay on, and the folder ends up with a record of every round. `ui-balance`, `ui-paper`, `ui-optimise` and `ui-zotero` in `test` try the research tools in the interface, the last one with a stand-in for Zotero. `node test/ui-online.mjs <folder>` and `node test/ui-industry.mjs <folder>` cover online data, openEPD, HSC Sim and One Click LCA. `node test/ui-dynamics.mjs <folder>` draws and runs a system dynamics model; `test/dynamics/compare.mjs` and `test/dynamics/coupled.mjs` compare the results with openLCA's library olca-sd. `node test/ui-editors.mjs <folder>` edits every kind of data in the interface. `node test/ui-model.mjs <folder>` and `node test/ui-projects.mjs <folder>` do the same for product systems, projects and reports. `node test/formats/roundtrip.mjs` writes all editable fields to an openLCA database with GreenDelta's library and compares what comes back. `node test/ui-layout.mjs <folder>` checks where things stand on the pages, at three widths in both themes. `node test/ui.mjs <folder>` drives the interface with Playwright and a stand-in for Claude Code. `test/parity` compares random networks with GreenDelta's `olca-core` 2.7.1 (Java 25), with the library on the class path. `node test/parity/systems.mjs <folder> <seed>` and `Systems <folder>` followed by `node test/parity/check.mjs <folder>` compare every impact and flow of random product systems, for all allocation methods, with and without regionalisation. With `details` after the seed, `Details <folder>` does the same for costs, normalised and weighted values, data quality, places, tags, Sankey links, and direct and upstream values. With `mc`, `Simulation <folder>` compares the Monte Carlo results. `node test/parity/links.mjs <folder> <seed>` and `Links <folder>` compare automatic links and group shares. `node test/parity/make.mjs <folder> <seed>` and `Parity <folder>` do it for processes. `node test/parity/database.mjs <database.sqlite> <folder> "<method>|<method>" 20`, `Database <copy of the .zolca> <folder>` and `node test/parity/database.mjs <folder>` compare the impacts and flows of 20 processes of a whole database; every solution on openLCA's side is put back into openLCA's matrix, because its sparse solver can fail on very dense networks and then returns zeros. The check fails on differences, on missing, doubled or non-finite values and when nothing was compared, and writes `check.csv`, `check.json` and `check.txt` with the hashes of the inputs. `test/formats` does the same for every file format: `Formats <folder> src/core/reference.json` writes the network with GreenDelta's exporters and records openLCA's totals (Java 25, `olca-io` 2.7.1), and `node test/formats/compare.mjs <folder>` opens the files here and compares. `node test/ui-files.mjs <folder> <output>` opens them through the interface. `node test/ui-results.mjs <output>` opens every view of a result, runs simulations and exports. `node test/ui-check.mjs <output>` tests incomplete results, fixed suppliers and the comparison. `node test/ui-database.mjs <output>` manages databases, checks and changes one as a whole and moves a model to another. `node test/ui-tools.mjs <output>` opens a connection and runs scripts, queries and formulas. `test/ipc` asks openLCA's own server and this one the same questions: `Reference <file> <port>` starts it, `node test/ipc/compare.mjs <file> <port>` compares. `node test/geo/map.mjs <folder> <seed>`, `Geo <folder>` and `node test/geo/map.mjs <folder> check` compare factors from maps, and `node test/ui-maps.mjs <output>` calculates them in the interface. `node test/ui-epd.mjs <output>` makes an EPD from a calculation and by hand. `node test/ui-team.mjs <output>` lets two people share a database in two windows. `node test/team/olca.mjs <folder> <class path>` shares one with openLCA's own team code, and `node test/team/scale.mjs <database> <folder>` times it with a large database. `node test/formats/library.mjs` writes and reads openLCA libraries. `node test/scale.mjs <folder>` makes a database of 25,000 processes and measures the usual steps. All test data are generated.

## Not supported yet

Files attached to a source stay in the database and are not exported. Compositions, balances, settings of an optimisation and links to Zotero are kept in versions of a team, but openLCA drops them when it saves the data.

Check the licence of a database before letting the assistant read it. MIT licence. Versions are kept with isomorphic-git (MIT). PDFs are read with pdf.js (Apache 2.0). Shapes are intersected with jsts (EDL-1.0), the JavaScript version of the library that openLCA uses. The map uses land outlines from Natural Earth (public domain) by way of world-atlas (ISC licence). openLCA is a product of GreenDelta, and this program is not affiliated with it.
