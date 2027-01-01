# Moving from openLCA

This page is for people who have worked with openLCA 2 and want to continue in Cogito LCA. openLCA does not have to be installed, and nothing in your openLCA databases is changed.

## Bring your database over

1. In openLCA, right-click the database and choose *Backup database*. You get a `.zolca` file. A `.zolca` file from a data provider works the same way.
2. In Cogito LCA, choose **Open a database file** on the start page, or drop the file on the window.
3. The file becomes a database of its own. A database of the size of ecoinvent takes about one and a half minutes and 1.5 GB of disk space.
4. Read the remarks at the end, if there are any. Data sets that could not be read are counted and named there.
5. Open **Database** and run the check. It finds broken references, wrong units and formulas that fail.

If the backup depends on openLCA libraries, open it together with their `.zip` packages. Before anything is read, the program lists the libraries, what they hold and what is missing. The version of a library is part of its name, and another version cannot take its place.

**You can also copy from a running openLCA 2.** Start its IPC server under *Tools, Developer tools, IPC server*, then choose **From a running openLCA 2** under Import / export. This suits single product systems, not whole background databases.

## Check that your results are the same

1. Open a product system you know and calculate it with the same impact method, amount and allocation as in openLCA.
2. Switch **Regionalised** on only if you calculated that way in openLCA.
3. If openLCA is running with its IPC server on, **Compare with openLCA** on the result page puts both results side by side, matched by the ID of the impact category.
4. Look at the status of each total. `partial` means that the value is openLCA's, but the model misses something that openLCA does not mention.

How well both programs agree, and where they differ on purpose, is described in [Methods and validation](methods-and-validation.md).

## Where things are

| In openLCA | In Cogito LCA |
|---|---|
| Navigation tree | Lists on the left. Actors, sources, locations, currencies and similar data are under **Other data** |
| Model graph and links of a product system | **Diagram**, **Table** and **Check** on the page of the product system |
| Calculation dialog and result editor | One result page with contributions, places, groups, Sankey diagram and inventory |
| Projects and reports | **Projects**, with a report as an HTML file |
| Parameter sets | On the page of the product system |
| Monte Carlo simulation | On the result page |
| Mapping files, replacing flows and suppliers | **Database**, Replace and Flow mapping |
| Database validation | **Database**, Check |
| Collaboration Server and Git | **Database**, Team |
| soda4LCA | **Database**, Online data |
| SQL, Python and formula consoles, log | **Tools** in the bar on the left |
| IPC server | **Tools**, Connections. Off until you switch it on |

New here: a history in which every change can be undone, reasons for inputs left out on purpose, element balances, optimisation, models from papers with the source of each number, and the assistant.

## What comes over, and what does not

| Data | Comes over | Remarks |
|---|---|---|
| Processes, flows, units, flow properties | yes | with formulas, uncertainty, prices, data quality and social aspects |
| Product systems with links and parameter sets | yes | links are kept as they are |
| Impact methods | yes | with regional factors, normalisation and weighting |
| Projects, stored results, EPDs | yes | |
| System dynamics models | in `.zolca` and XMILE files | JSON-LD has no place for them |
| Positions of the boxes and notes in a model graph | yes, from `.zolca` and JSON-LD files | all boxes have one size here, so distances can grow until none covers another. Sizes, open lists of inputs and colours of the editor are not taken over |
| Files attached to sources | yes, from `.zolca` and JSON-LD files | one file per source. Further files and files that are missing are named after opening |
| Encrypted libraries, libraries with total results only | no | |
| Uncertainties in a library | yes | fitted to the values of the library, see [Methods and validation](methods-and-validation.md) |
| Databases on a MySQL server | not directly | make a `.zolca` backup in openLCA first |
| Python scripts through `olca-ipc` | yes | they run without changes |
| Python scripts written for openLCA's own editor | no | they call openLCA's Java classes and have to be rewritten. **Tools, Python scripts, Check for openLCA** names the lines and what stands for them here |

## Checklist for an old project

1. Opened without remarks, or each remark is understood.
2. **Database, Check** shows no errors. Distributions with impossible values are listed there. openLCA ignores them without a word.
3. The number of processes, product systems and methods is the same as in openLCA.
4. The diagram of each important product system looks as it did, and its **Check** view shows no broken links.
5. Sources have their files.
6. The totals of each important product system equal those of openLCA, with the same method, amount, allocation and regionalisation.
7. In the result, **Coverage** explains each flow that has no factor.
8. Scripts run, or the check of the script says what to change.
9. Keep the `.zolca` file as it was.

## Going back to openLCA

You can return at any time. **Import / export** writes `.zolca` and openLCA JSON-LD, among other formats. openLCA does not know some of what this program adds, and drops it when it saves the data: sources of single values, reasons for cut-offs, compositions, settings of balances and optimisations, and links to Zotero. The numbers of the model are not affected. Diagrams go along. Files attached to sources go along if you say so, because papers are often under copyright.

## Known limits

- The Windows app and its installer are not signed yet, so Windows shows a SmartScreen warning.
- A calculation keeps the network of the background database in memory. With ecoinvent, plan for 3 GB of free memory.
- Attached files are written to `.zolca` and JSON-LD files only.
- On one Windows laptop, the check of a database of the size of ecoinvent ended the calculation service in the desktop app in most attempts. No data was lost, and the cause is still being looked for.
- Writing an openLCA library of 25,000 processes takes about 8 minutes.
- The interface is in English and Chinese.
- Comments and reviews of the Collaboration Server are not supported, and work with a running Collaboration Server has not been tested.
