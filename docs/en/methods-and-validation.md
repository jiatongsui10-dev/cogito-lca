# Methods and validation

What the program calculates, how it was checked, and what has not been checked.

## How a result is calculated

1. **Supply chain.** Starting from the reference process, each input is linked to its supplier. Every process appears once, and loops are allowed. The scaling of all processes solves `x = d + Z·x`, where `d` is the demand and `Z` holds what one unit of each product needs.
2. **Solving.** Small systems are solved directly (LU decomposition with pivoting), large ones step by step (Gauss–Seidel, then BiCGSTAB). No processes are cut off to save time. A solution whose error is too large is refused, not shown.
3. **Inventory and impacts.** The flows of all processes are added up and multiplied by the factors of the impact method.
4. **Second way.** Each total is calculated again by carrying the intensities up the supply chain. If the two differ by more than 1 in a million, the program shows an error instead of the result.
5. **Allocation.** None, physical, economic or causal, or the default of each process, as in openLCA. A missing causal factor counts as 1.
6. **Uncertainty.** Monte Carlo simulation with normal, log-normal, triangular and uniform distributions, of amounts, parameters and impact factors. If a formula fails in a run, the run goes on with the stored value, as in openLCA. It is counted as incomplete and marked, because leaving it out would favour the values that work. Failed runs are counted and have no values. A distribution with impossible values, such as limits in the wrong order, has no effect, as in openLCA. The result names it.
7. **Status.** Every total is `valid`, `partial`, `unavailable` or `failed`. The reasons are listed with it. Inputs without a supplier and flows without a factor give a warning. Simulations, parameter ranges and system dynamics models carry the same status for each run or step.
8. **One version of the data.** A long calculation uses the database as it was when the calculation started. Changes saved in the meantime count from the next calculation on.
9. **Single score.** A category without a factor in the chosen set is missing from the score, and the score is marked as incomplete. A weight of 0 is a choice and is shown as such.

The rules follow openLCA's calculation library `olca-core` 2.7.1, so that existing models keep their results.

## What was compared with openLCA

"The same" means equal apart from rounding.

| What | Compared with | Result |
|---|---|---|
| ecoinvent 3.12, cut-off: 24 processes, EF v3.1 and ReCiPe 2016 v1.03 midpoint (H), on Windows | `olca-core` 2.7.1 | 1,032 impacts and 65,928 flows the same, largest relative difference 3 in 10 trillion |
| Generated database of 26,000 processes: 8 processes | `olca-core` 2.7.1 | the same, largest relative difference about 1 in 10 trillion |
| Random product systems, all allocation methods, with and without places | `olca-core` 2.7.1 | impacts, flows, costs, normalised and weighted values, data quality, contributions and Sankey links the same, apart from the differences below |
| Monte Carlo simulation of random systems | `olca-core` 2.7.1 | same distributions within the scatter of random numbers |
| Three invented research cases (black mass, salt lake, spodumene) | `olca-core` 2.7.1 | 948 values the same. They also match plain arithmetic by hand-written formulas |
| 100 comparison models in six groups, see below | `olca-core` 2.7.1 | 100 of 100 the same in demand, scaling of every process, inventory, impacts and the direct share of every process: 3,157 values, largest relative difference 5 in 10 trillion |
| File formats, read and written | `olca-io` 2.7.1 | same totals after the exchange |
| Factors from maps | openLCA's own code | the same, except for shapes that openLCA leaves out |
| System dynamics models: 1,000 random ones | `olca-sd` | the same, apart from rounding that some models magnify |
| Team repositories, in both directions | `olca-git` 2.7.1 | no differences |

The 100 models are 20 small ones (units, signs, waste, credits, zeros), 15 with several products, 15 with supplier choices and loops, 15 with parameters and units, 15 with places and method versions, and 20 variants of the research cases. The first 80 were also calculated by hand. The permitted difference, 1 in a million, was set before the first run. A model with several indicators counts once.

The program is also tested with damaged and locked databases, with recovery from its backups, and with a study handed over to a second installation, which gives the same values.

In a load test of one hour on Linux (version 0.17.2), 2,776 steps ran in random order: edits, calculations, simulations, imports, exports, backups, idle time, sleep and sudden ends. The program did not crash, no confirmed change was lost, and its memory stayed below 120 MB. A run of 40 minutes on a busy disk gave the same result. On a Windows laptop, one hour with version 0.17.4 and 3,326 steps also passed without a crash or a lost change. In an earlier hour there, with version 0.17.1, no confirmed change was lost, but the calculation service crashed once during a simulation and failed to start once. The cause was not found; that laptop also crashes other programs. Since version 0.17.3 the program starts the service again by itself.

In normal use no result depends on a connection to openLCA.

### Which version was checked

| Check | Version |
|---|---|
| Random product systems, Monte Carlo simulation, 100 comparison models with the variants of the research cases, file formats, the program's own tests | 0.18.0 |
| Load test of one hour | 0.17.2 on Linux, 0.17.4 on Windows |
| ecoinvent 3.12 | 0.18.0 with the corrections below, on Windows, with values identical to 0.17.4. Earlier 0.17.4, 0.8.1, 0.9.0, 0.16.0 and 0.17.1 |
| Generated database of 26,000 processes, maps, system dynamics, team repositories | the version that brought them, 0.17.0 or earlier |

### Uncertainty from a library

openLCA writes the distributions of a library into files, but its own reader does not use them. A library holds the distribution of the amount as it was first entered, and beside it the amount after conversion to the reference unit, scaling to one unit of product and allocation. This program moves and scales the distribution so that its centre is the amount of the library, and keeps its shape. A uniform distribution does not say where its centre was. It is kept if the amount lies between its limits, and left out and counted otherwise. 30 known distributions of all kinds were written to a library by openLCA's own code and came back as expected: 13 as written, 17 fitted, 5 more uniform ones left out.

### Changed in 0.18.0

- The upstream values of an impact category are worked out when they are first opened. The totals are the same. With 25,000 processes and 25 categories, a second calculation took about 3 instead of 5 seconds. The first one (about 13 seconds) and the memory (about 2.5 GB) hardly changed. The second way of point 4 is still taken for every category at once, and for each single one when it is opened.
- A parameter range ends exactly at the given last value.
- A model moved to a database with other units keeps its uncertainties. Before, they were dropped for amounts whose unit changed.

### Corrected after 0.18.0

Earlier versions showed these results as complete, or showed a number where there is none. Repeat the calculation if one of them fits your model:

| What was wrong | What happens now |
|---|---|
| A parameter set or scenario names a parameter that no longer exists, for example after it was renamed. The value had no effect and nothing said so | The result is incomplete and names the parameter |
| A loop needs more of its own products than it makes. The equations still have a solution, often a plausible one with the wrong sign | No result. The message names the processes |
| An amount, an impact factor or an allocation factor has no value | It still counts as 0, and the result is incomplete |
| A conversion factor of 0 counted as 1 | The calculation stops and names the flow |
| A price has no usable currency | The costs are incomplete, the impacts are not affected |
| An incomplete result saved as a process, result, EPD or scenario lost its mark | The mark and its reasons are saved with it, and every model that uses it is incomplete too. Data sets saved earlier carry no mark, so save them again |
| A formula with `random()` did not follow the seed of a simulation | The same seed gives the same runs. A single calculation warns that its result changes each time |
| Another program changed the open database. The next calculation used the old data | The new data are used |
| A random draw too large for a number counted as 0 | The run counts as failed |
| The sensitivity list showed a parameter with the value 0 as one without influence | It shows no influence value, because a share of 0 moves nothing |

Exported workbooks now name the version of the program, the database and its version. A loop that contains a credit is not judged, because a credit can make up for the need.

### Large product systems

Up to 0.18.0, product systems with hundreds of thousands of links made the program very slow. In a test with 17,000 invented processes and 510,000 links per system, one calculation was not finished after 100 seconds, and each system read stayed in memory. The same calculation now takes about 7 seconds the first time and 3 to 4 seconds for each further system, and only the links of the last few systems stay in memory. The results are the same.

Databases made by earlier versions can be used as they are. Compact them once (Database, Compact) to bring them into the new layout. This needs free disk space for about three more copies of the database, and took two and a half minutes for 9 GB in a test. If you still have the original file, such as a .zolca file, and have changed nothing since, importing it again can be quicker for very large databases.

### Corrected in 0.17.4

These faults of 0.17.3 and earlier can concern results you already have:

- A parameter range, simulation, optimisation or system dynamics run could mix two states of the database if something was saved while it ran. Repeat such runs.
- Runs and steps in which a formula failed used the stored value without saying so. Repeat simulations and ranges of models whose formulas can fail, such as a square root or a division.
- The check against a recorded project result did not notice other weights, new categories, or another status, unit or currency. Record the result again, so that the weights are recorded too.
- The single score in projects did not say that a category had no factor.

## Known differences

- **A flow used both as input and as output**, in a category without a direction: openLCA takes the sign from the use it reads first, this program from the category of the flow.
- **Regionalised, with processes that have no place:** openLCA can drop the place of other processes, depending on their order. This program keeps it.
- **Several possible suppliers and none chosen:** openLCA takes any of them. This program takes one from the same place and shows a warning.
- **A process names a supplier that is gone:** this program reports it and uses no other one.
- **A loop that needs more than it makes:** openLCA shows the solution of the equations. This program shows none and names the processes.
- **Analysis groups:** shares are exact here. `olca-core` 2.7.1 uses an approximate method.
- **Factors from a map:** openLCA leaves out shapes whose outline crosses itself. This program repairs them and says so.

## What was not checked

- ecoinvent cut-off holds no multi-product processes, and the methods used have no factors for places. So allocation and regionalised calculation were compared with openLCA only on generated models and the research cases. Other system models of ecoinvent were not compared.
- The reading of `.zolca` files uses openLCA's own import library. A fault in that library would affect both programs alike.
- Results of optimisation, element balances and models from papers have no counterpart in openLCA. They are covered by the program's own tests.
- NSGA-II, the search used for non-linear optimisation, may miss the very best solution. Linear models are solved exactly.
- No independent expert has reviewed the program. For a published study or an EPD, a review of the study is still needed.

## Repeat the checks

`npm run accept` runs all checks of the source code and ends with one of three answers. It needs about five minutes.

- `VERIFIED`: everything that is required ran and passed.
- `NOT VERIFIED`: something failed.
- `INCONCLUSIVE`: nothing failed, but something required did not run, for example because openLCA's library is missing (`node converter/build.mjs` gets it).

Required are the program's own tests, ten comparisons with `olca-core`, and a test of the tests: 20 deliberate faults are put into copies of the program, and the tests must notice each of them. Among the tests are laws that hold for every correct program. For example, 150 random models must equal a solution in exact fractions, in every unit and order. The checks run with temporary databases, and your own data are compared before and after. `--database=<file.sqlite>` also calculates a copy of a real database, `--window` adds the tests in a browser. The report is in `acceptance/last/report.md`. An installer can be built only from a state of the program that ended with `VERIFIED`.

The single comparisons are in the folder `test` of the source code. `npm test` runs the program's own tests. `test/parity` compares with `olca-core`, including the 100 models (`test/parity/hundred.mjs`) and a whole database of your own, such as ecoinvent (`test/parity/database.mjs`). All test data in the repository are generated, so no licensed data are needed.

## What to report in a study

Name the program and its version, the background database with version and system model, the impact method with version, the allocation, whether the calculation was regionalised, the status of each total, and the reasons for inputs left out. The report of a project lists the method with its version, whether it was regionalised, the product systems with their versions, and the allocation of each variant. Add the version of the program and of the background database yourself.
