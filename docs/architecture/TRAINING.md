# Training runtime and family semantics

These documents describe current state. Start at [SYSTEM.md](SYSTEM.md); load only the sources relevant to the requested change. Matching tests sit beside their owner.

## Agent loading

| Task | First sources |
| --- | --- |
| Training lifecycle, setup, virtual pattern, attempts, recovery, retry | `src/features/training/TrainingRuntime.ts` and its tests |
| Single/Drill activities, selected pools and countdown | `src/features/training/TrainingRuntime.ts`, `trainingDrill.ts`, `components/TrainingDrill.tsx` |
| Completed Execution/Recognition history, catalogue performance, Insights and Random/Review | `src/features/training/trainingHistory.ts`, `trainingPerformance.ts`; composition in `src/app/Controller.ts` |
| Reference checkpoints/progress and frame handling | `src/cube/training.ts`; conversion boundary in `src/cube/frames.ts`; shared visual move semantics in `src/cube/moveGuide.ts` |
| F2L targets, catalogue/exact history, slots/protected slots, completion | `src/cube/f2lTraining.ts`, `f2lTrainingCases.ts` |
| Full/2-Look OLL/PLL targets, AUF, variants or stage completion | `src/cube/lastLayerTraining.ts`, `lastLayerCases.ts`, `lastLayerTwoLookCases.ts` |
| Training presentation | `src/features/training/components/Training.tsx`, `F2LTraining.tsx`, `TrainingWorkspace.tsx` |
| Guided curriculum/planning and independent context browsing | `trainingCurriculum.ts`, `trainingPlanner.ts`, `trainingBrowseContext.ts`, `components/TrainingGuided.tsx`, `TrainingInsights.tsx` |
| F2L thumbnails | `src/cube/f2lThumbnail.ts`, `src/shared/ui/F2lCaseThumbnail.tsx` |
| Generated OLL/PLL authority | `scripts/speedcubedb.ts`, `scripts/fetchAlgs.ts`, relevant domain tests; generated data only when needed |
| Advanced F2L source authority | Relevant authority/generator module and its tests; generated data only when needed |

Load [RUNTIME.md](RUNTIME.md) for application routing/physical ownership, [CUBE.md](CUBE.md) for frames, and [PERSISTENCE.md](PERSISTENCE.md) for historical Solve storage.

## Historical Solve to F2L Training boundary

F2L Training needs some factual information from historical solves, but the persisted `Solve` record belongs to `src/app/types.ts`.

`src/cube/f2lTraining.ts` therefore defines the narrow structural input:

```ts
F2lTrainingSolveInput
```

It contains only the solve facts required to reconstruct an F2L training target, including:

- solve ID;
- scramble;
- optional scrambled facelets;
- timed moves;
- optional grip track;
- the analysis cross face when available.

This preserves the dependency direction:

```text
Controller / persisted Solve
        |
        | structural subset
        v
F2lTrainingSolveInput
        |
        v
src/cube/f2lTraining
```

The cube layer does not import `Solve` from `src/app/types.ts`.

The same narrow structural facts are used by exact OLL/PLL training. Historical
training preserves the solve's phase boundary and recorded grip where available;
catalogue training may randomize AUF, but exact historical targets do not.

## Training lifecycle

Training owns reference algorithms, exact checkpoints, checkpoint keys and
confirmation progress. Guide construction finds each checkpoint's actual centre
orientation before calling the shared cube-domain `moveGuideForToken`; rotations,
wide turns and slices can change that frame. React previews exact checkpoint
facelets separately from live progress and never mutates runtime or physical state.
`TrainingAlgorithmGuide` maps confirmed/preview indices into the controlled shared
`MoveSequence`, retaining Training navigation and Follow current behavior.

Generic token kind, axis, layer interval, direction and half-turn representation
belong to `src/cube/moveGuide.ts`, shared with Replay; React only presents those
facts. Replay retains its recorded-action/timestamp/grip reconstruction ownership.
Its cursor counts applied actions: the token/arrow show the next instruction,
while phase move highlighting consumes the last applied action. Returning from
Training restores that cursor and speed, paused, through the existing App contract.

### Shared Training lifecycle

TrainingRuntime owns one target, setup tracker, virtual pattern, attempt timer,
move list, guide, recovery lifecycle, and result shape. Controller owns application
routing/composition and common input routing; PhysicalCubeRuntime owns the
physical CubeModel. Controller delegates Training moves
and lifecycle actions through narrow injected dependencies. The shared target
preparation pipeline preserves the direct catalogue F2L setup optimization before
falling back to `algBetween()`. Timer and Training own separate recovery cancellation
tokens and use `src/shared/recovery.ts` for the shared raw two-path calculation.
Training recovery transforms complete algorithms into the target frame. Family-specific cube modules own
target construction, references, and completion rules. F2L keeps its catalogue and
slot semantics. Last-layer targets own their training set and explicit completion
goal: orient edges, orient the last layer, permute corners, or solve the cube.
Completion and reference validation use that target goal after solver-frame and
centre normalization, with F2L required to remain solved.

Training targets loaded virtually use a separate ephemeral pattern. The normal
`CubeModel` remains the application's belief about the physical/normal cube.
Training live state is ephemeral. Completed attempts may be persisted as dedicated
`TrainingAttempt` records, but never become normal `Solve` records or normal solve
statistics.

Full OLL/PLL catalogue data is generated from SpeedCubeDB, behaviourally validated
ahead of time, and checked into `src/cube/algBank.generated.ts`. The 2-Look OLL/PLL
catalogue is checked-in J Perm-derived source data in
`src/cube/lastLayerTwoLookCases.ts`. Neither source is fetched at application
runtime. Both sets use this same TrainingRuntime-owned lifecycle.

Settings independently select the catalogue for OLL and PLL catalogue Training
and Random Case selection; both default to Full. Changing the active family's set
cancels its target/attempt while preserving family and setup/virtual mode.
Historical exact OLL/PLL step practice retains Full case/reference and completion
semantics, independently of these settings; solve analysis is unchanged.

Do not model 2-Look OLL/PLL as a subset or alias of Full cases. This rejected
alternative cannot represent the stage-specific recognition cases and completion
boundaries (orient edges, permute corners). Aliases would make targets,
completion, thumbnails, and random training incorrect.

2-Look first-look catalogue targets are projections over the existing Full
OLL/PLL catalogue rather than one canonical complete cube state. OLL
edge-orientation cases derive their variants from all Full OLL states with the
corresponding dot/opposite/adjacent edge arrangement. PLL corner-permutation
cases derive their variants from Full PLL states whose corner stage is solved by
the corresponding J Perm Diagonal/Headlights algorithm. Classification excludes
states whose corners are already permuted up to AUF, including generated EPLL
setups with an AUF offset; Training completion still requires exact corner
alignment to centers in the normalized Training frame.

The selected 2-Look case owns the recognition identity, authoritative J Perm
core algorithm, and completion goal. The Full-case variant supplies the
downstream state that is irrelevant to that first look, which may include a
second-look skip. References search leading U alignments independently of the
target's physical AUF; PLL first-look references also include a final AUF when
required to reach exact corner completion. Both alignment moves belong to the
executable reference and its Training execution/STM result.

The cube domain derives and validates variant pools and constructs concrete
targets. Live catalogue attempts uniformly select a Full-case variant and
independently randomize AUF through one TrainingRuntime helper used by selection,
Again, and virtual automatic reload. Random Case continues to select among the
10/6 visible 2-Look identities before choosing a variant. Library previews use a
deterministic representative and mask irrelevant state.

### Physical versus virtual Training state

The normal `CubeModel` continues to represent the physical or normal keyboard-driven cube.

Virtual Training practice uses a separate ephemeral TrainingRuntime-owned pattern.

A selected F2L, OLL, or PLL training target must not replace the normal `CubeModel`.

Replacing it would conflate:

- desired training state;
- actual physical state;
- hardware synchronization;
- timer state;
- mode switching.

### Training from solve review

A historical F2L, OLL, or PLL step may be turned into an exact training target.

That operation consumes the narrow historical-solve facts described by `F2lTrainingSolveInput`; it does not redefine the persisted Solve model or normal solve-analysis ownership.

Completed exact solve-step attempts retain their source Solve/step identity in
Training history, independently of whether that Solve is still present. They
remain outside ordinary Timer history/statistics and do not affect catalogue mastery.

## Single and Drill activities

```text
Training
├── Single
│   ├── Setup cube
│   └── Virtual case
└── Drill
    ├── Execution (virtual case)
    └── Recognition (virtual case, answer-driven)
```

Activity and case mode are separate concepts. Both activities use the same
TrainingRuntime target construction, virtual pattern, move handling, completion,
reference matching and completed-attempt callback. Exact solve-step practice always
stops Drill and switches to Single. Single retains manual case selection,
Random/Review, Again, guide previews and virtual auto-reload with result preservation.

Drill current configuration is ephemeral runtime state: one current catalogue family/context,
selected case pool, Execution/Recognition task and Sequence/Random/Weighted worst strategy. F2L pools retain
Basic/Advanced library and position; OLL/PLL pools retain Full/2-Look set. Cards toggle
membership rather than loading targets. Select all/Clear operate on that catalogue.
Sequence cycles in catalogue display order and starts over on each run. Random is
uniform; Weighted worst uses only the selected pool and reads Controller's latest
Training history at each round. Both random strategies exclude the previous case
when alternatives exist. Pure selection lives in `trainingDrill.ts`, without target
construction, UI clocks or persistence.

Execution weights start at Practised 1, Learning 3, New 4, Needs review 6. Positive median STM
delta adds at most 4. Timing regression adds at most 4 using `(ratio - 1) * 5`,
preferentially from Drill case time, otherwise registered move span. Current-run solved weakness uses the same capped delta/timing adjustments, taking
the stronger historical/run signal to avoid double-counting completed attempts that
already entered history. Each skip in a case's last five run outcomes adds 6, capped
at 12. Neither skips nor run signals alter persisted case status. The draw walks
cumulative positive weights using an injected RNG, still excluding immediate repeats.

Start captures the catalogue context, forces virtual mode, clears Single state and
begins a fixed 2-second countdown. No target is prepared or revealed early. Expiry
constructs the next catalogue target through the shared preparation path, increments
the round and records reveal time. Physical turns manipulate the separate virtual
pattern; the physical CubeModel is never replaced. During ready/solving the cube is
visible but its identity, group, metrics, algorithms, token guide and arrows are
concealed. Library styling shows only pool membership, never the active answer.

Completion publishes/persists one Drill fact and holds the completed target,
case statistics and references until explicit progression. Next case reveals the
next target immediately, with no inter-round countdown. Four consecutive D or D'
quarter-turns on the result screen invoke the same operation for all families and
both tasks. Those command turns remain physical moves but never enter the next
virtual attempt. Turns during a revealed execution case remain immediate solve
input, never shortcut detection. Recognition and held results render static patterns.
Skip is available before or during execution; it reveals the answer and appends
only an ephemeral skipped outcome. The virtual pattern and guide return to the
original target for solution review, without changing the physical cube. Abandoned
turns are cleared. Retry case restores the exact target, discards
unfinished moves and resets reveal timing without saving an incomplete attempt.
Retrying a finished round starts a fresh round without rewriting its completed fact.
The initial countdown remains two seconds. Stop cancels every phase, abandons incomplete work and clears target/result. It
retains pool/strategy and enters an explicit ephemeral summary when outcomes exist;
otherwise it returns to configuration. Family changes stop and clear incompatible
pools. F2L library changes clear pools; position changes preserve case names during
configuration. Neither can change during a run. Changes to the active last-layer set
stop/clear Drill, even during initial countdown. Leaving Training cancels the run/summary entirely while retaining configuration; an
active Drill cannot detour into Statistics.

`TrainingResult.caseTimeMs` measures case reveal to detected completion, including
recognition and registered turns. It is null for Single. Persisted attempts record
`activity: single | drill` and this case time. The compatibility field `elapsedMs`
means registered move span (first registered cube move to last), not full case time
or pure recognition time; a one-move span is zero. Derived metrics and UI use
Move span/Best move span/Recent move span. Drill result case time is primary.

### Current run feedback and summary

Drill distinguishes configuration, running and completed summary explicitly within
TrainingRuntime. Start resets ephemeral outcomes and the sequence cursor while
retaining pool/strategy. Solved outcomes retain case ID, case time, move span, STM,
delta and completion timestamp, and also emit the existing persisted TrainingAttempt.
Skip appends only an ephemeral skipped outcome; it remains outside persisted mastery.
Selection reads both current outcomes and Controller's latest history each round.

Pure `trainingDrillSummary` derives completed round/solved/skipped counts and solved-only
average/best case time and average STM. The active round counter includes the revealed
case; completed counts exclude incomplete work. While running, presentation replaces
the full catalogue with compact run context without changing the selected pool.
Answers remain concealed until completion/skip, and the cube remains prominent.

Stopping after outcomes enters summary. Weak-case ranking remains restricted to the
selected catalogue: most skips, largest run time regression (both historical best case time
and run average, taking the larger regression), positive recent median STM delta, historical review status,
then catalogue order. Display/action pools are bounded to five meaningful weak cases.
Summary retains its captured family/library/position or family/set context even when
Settings changes. Recognition summary actions refuse incompatible catalogue context until the
run's Training set is restored, preserving the captured pool rather than silently
clearing it. Execution summary exit, leaving Training or switching activity resumes
current catalogue rules and clears incompatible IDs.

Drill weak cases configures those IDs with Weighted worst; Repeat same set
retains pool/strategy. These actions clear previous outcomes and return to configuration,
requiring explicit Start. No persistent DrillSession or skip record exists;
reload discards outcomes/summary, retaining only solved TrainingAttempt facts.

Ready recognition with no countdown does not require continuous RAF. The reveal
timestamp stays independent of ticks; first move restarts the shared clock, and case
time includes the entire unticked wait. Solving and countdown require ticks.

## Personal algorithms and catalogue identity

`TrainingCatalogueIdentity` in `app/types.ts` owns durable catalogue identity.
`app/trainingCatalogue.ts` encodes the shared JSON tuple key: F2L uses family,
library, case name and position; OLL/PLL uses family, Full/2-Look set and case ID.
AUF does not split an identity. Performance, review, weighting, preference storage
and case-card markers share this key.

Canonical references are repository/source authority. One user-owned
`TrainingAlgorithmPreference` per catalogue key stores a stable source/core
algorithm, catalog/custom source, optional note and timestamps. It is independent
of Sessions, Settings, history and Saved Drill presets. The Training workflow
validates syntax and catalogue completion before explicit save or JSON import:
F2L uses the normal solved base and protected-slot semantics; last-layer validation
checks every relevant variant and AUF with its stage completion goal. F2L save/import
validation also checks all four supported AUFs through the existing target builder
and personal-reference resolver.

Controller owns the preference Store and serializes saved-drill/preference writes
through one Training configuration mutation queue, separate from attempt writes.
Writes persist before publication. Save captures its catalogue identity; after
navigation it updates the global Store but refreshes only a still-matching target.
Export/import wait for configuration mutations and completed-attempt writes.

TrainingRuntime receives a narrow preference lookup and derives a separate ephemeral
resolved reference for the concrete target. It owns no preference persistence/key/note.
The source algorithm stays stable; the executable algorithm includes target-specific
alignment. Canonical references and ranks remain unchanged. Stale unresolved
preferences fall back to canonical guidance and remain available for editing/removal.
Exact solve-step practice never inherits catalogue preferences.

Single guidance, checkpoints and arrows use My algorithm when resolved, otherwise
canonical rank 1. Refreshing a preference uses the existing target: setup, pattern,
AUF, variant, lifecycle and completed result remain unchanged. Editing/refresh is
refused once solving starts, so an attempt's benchmark stays fixed. Drill conceals
answers during recognition/solving but evaluates the personal benchmark and reveals
it after completion; management remains Single catalogue presentation only.

Reference matching evaluates canonical and preferred references independently using
existing strict checkpoint semantics. STM priority is matched preferred, matched
canonical, then observed. Canonical `delta` retains its historical meaning.
Results snapshot preferred executable algorithm, STM, match and delta; attempts
persist the nullable preferred numeric/match facts from that completed snapshot.
Adaptive efficiency and ephemeral Drill outcome delta use `preferredDelta ?? delta`
from each attempt, never today's preference applied retroactively. Timing is unchanged.

## Smart catalogue generation

The runtime selects concrete variations through its injected RNG (including Random,
Review, AUF, underlying Full variant and answer ordering). Family-owned cube builders
construct and validate them. F2L applies AUF as a held/Training-frame U turn after
positioned setup. Full last-layer uses existing AUF construction; 2-Look first-look
uses the existing underlying Full-case variant authority. Per-catalogue-key last
variation is ephemeral runtime policy: avoid immediately identical AUF/variant when
alternatives exist. Single Again, virtual automatic reload and both Drill tasks use
these same seams. Exact historical targets never vary.

Concrete AUF/variant is not durable catalogue identity. `sourceAlg` stays stable;
canonical/personal executable `alg` resolves each exact generated target. Physical
F2L direct setup includes AUF and must match the exact target; unsupported wide/slice
setup retains `algBetween()` fallback. An already exact physical target uses an empty
tracker. Protected-slot/cross completion rules remain unchanged.

## Recognition Drill and historical facts

Recognition extends TrainingRuntime's existing countdown/run/summary lifecycle;
it has no separate runtime. The target and bounded textual choices publish after
preparation completes, with `caseRevealedAt` at publication. No RAF is kept alive
while awaiting an answer. One offered case ID ends the round, with response time
from publication to answer; an incorrect answer is final. The correct identity,
chosen identity, outcome and response time remain visible until explicit Next. Cube turns return before altering the virtual target or execution state.
Skip reveals the target but persists no answer. Concealment hides identity, group,
references, My Algorithm, performance, active catalogue and guide until answer/skip.

Choices come only from the selected single catalogue: correct case once, up to three
distractors, same authoritative group first, remainder from the pool, no duplicates.
Injected RNG shuffles choices. Two/three selected cases expose all selected choices.

`TrainingRecognitionAttempt` is a separate historical answer fact: UUID/timestamp,
explicit Drill run ID/round, durable catalogue target, answer case ID and response
milliseconds. Correctness derives from target/answer, never a persisted boolean.
Each Start creates a fresh run ID; Execution TrainingAttempt completion also snapshots
this ID and actual revealed round. Single and legacy attempts use null/null. There
is no persistent DrillSession, Solve or skip record.

Recognition performance derives attempts/correct/incorrect/accuracy, best and median
correct-response time, latest-five accuracy/wrong count/timing and last practice.
Wrong answers never enter speed medians. New is zero attempts, Learning is one/two;
after three, Needs review means latest-five accuracy below 80% or correct median
more than 20% slower than correct PB; otherwise Practised. Missing speed stays null.
Recognition Weighted worst reads Recognition history, not Execution: bounded status,
incorrect-answer/timing and ephemeral skip signals. It takes the stronger historical
or current-run signal to avoid counting persisted answers twice. Weak-case ranking
prioritizes incorrect/poor accuracy, skips, timing regression and historical review,
with catalogue-order ties. Summary shows rounds/answered/correct/incorrect/skipped,
accuracy and correct-only median/best time. Weak-case/Repeat actions retain task and
context and return to configuration without Start.
Weak rows keep current-run incorrect/skipped counts separate from recent historical
wrong counts; the stronger error signal affects ranking only. When only one case is
weak, Recognition adds exactly one support case from the captured selected catalogue,
preferring the same authoritative group, then catalogue order. It is labelled support,
never weak. A captured pool without two valid cases cannot configure Recognition.

## Training Insights

Practice/Guided/Insights is local React presentation, default Practice. Live Single
solving or any running Drill latches the view to Practice, which remains selected
after result/stop/summary. The user must explicitly navigate again. Browsing never
resets runtime or Timer context.
Insights owns independent All/F2L/OLL/PLL filters and exact Basic/Advanced plus
position or Full/2-Look context. Filtering happens before case/group/confusion,
trend-window and later-round derivation. Overall includes exact execution history;
Selected context includes only matching catalogue history, consistently across surfaces.
Training-owned pure analytics reuse execution performance and derive Recognition,
personal benchmark match-rate/delta snapshots, case/group dimensions, explicit wrong-
answer confusion pairs and chronological task-specific windows (25/50/100/All).
Case identity is the shared catalogue contract; AUF/underlying variants aggregate,
while library/position/family/Training-set remain distinct. Exact execution facts can
contribute to overview but not catalogue case metrics. Historical efficiency remains
`preferredDelta ?? delta`; today's preference Store is never an analytics input.

Runs with six or more completions support chronological-half comparisons. Execution
compares median case time with at least two finite positive observations per half
(and effective STM where available); Recognition compares
accuracy and correct-only speed, requiring two correct answers per half for speed.
Across qualifying runs report median later-round differences, not physiological
fatigue or causal training effectiveness. Unavailable values remain null. Timer
Statistics continues consuming Solves only.

## Saved Drill presets

```text
Drill configuration
  ephemeral current configuration
  optional persisted named TrainingDrillPreset
```

`trainingDrillPresets.ts` constructs and edits configuration-only records; Controller
owns their separate Store and delegates persistence to `db.ts`. Each record has a
stable UUID, a trimmed name (1-80 characters), creation/modification timestamps,
discriminated catalogue context, selected case IDs, strategy and task. Legacy missing
task means Execution. Execution requires one selected case; Recognition requires
at least two distinct selected cases. Duplicate names
are allowed; context metadata distinguishes entries. Presets remain single-family
and single-catalogue. F2L owns Basic/Advanced library and position; OLL/PLL owns
Full/2-Look. The durable context/strategy value contracts live in `app/types.ts`
and are reused by `trainingDrill.ts`; selection policy stays in Training.

Loading restores context and hydrates the existing TrainingRuntime configuration,
without selecting/revealing a case or starting a countdown. OLL/PLL loads synchronize
the applicable Settings preference through a narrow Controller boundary. The prospective
Settings record persists before Settings/catalogue/runtime publication. A failed write
leaves Settings and the exact current runtime context/pool/strategy/task unchanged. Controller exposes a preset-application
`trainingDrillConfigurationApplying` busy Store and refuses Drill Start until loading finishes;
there is no hidden preset catalogue preference alongside Settings. The other family's
preference remains unchanged. F2L loads restore remembered library and position.

The runtime owns no preset ID/name and has no link back to the record. Editing a
loaded pool changes only current configuration; Update explicitly replaces context,
cases, strategy and task while retaining ID/name/creation time. Rename changes only the
name/modification time. Loading does not edit timestamps. Delete removes the record
without changing current configuration. Record edits persist before Store publication;
failed writes report through Controller's error path and retain the existing Store.

Save/Update/Load require configuration, never a run or summary. Saved-drill controls
subscribe once to Controller.trainingDrillPresets and manage only local presentation
selection/inline editors. Weak-case summary actions and Repeat same set remain
ephemeral; their configurations can subsequently be saved explicitly. Runs, outcomes,
countdowns, targets, guides, patterns and summaries never enter preset records.

## Guided curriculum and adaptive planning

`trainingCurriculum.ts` derives exact-catalogue per-case facts from the existing
Execution and Recognition histories, reusing their performance aggregations.
`trainingPlanner.ts` consumes these facts and catalogue metadata; neither module
interprets cube state. AUF/variants aggregate within the existing catalogue key.
Historical execution efficiency remains `preferredDelta ?? delta`, never today's
algorithm preference applied retroactively. Shared Training helpers own meaningful
execution duration eligibility, recognition timing ratios and explicit confusions.

Stages describe current evidence and can regress:

| Stage | Evidence |
| --- | --- |
| New | Neither history contains an attempt |
| Learning | Any history, fewer than three Recognition attempts |
| Recall | At least three Recognition attempts, but Recognition is not Practised or Execution has fewer than three |
| Reliable | Established counts and Practised Recognition, without all Fast conditions; Execution review remains an explicit weakness here |
| Fast | Both dimensions Practised, at least five attempts each, perfect latest-five Recognition accuracy, available timing ratios at most 1.15, available recent effective STM delta at most zero |
| Maintenance | Fast plus at least ten attempts each and combined first-to-last practice span at least seven elapsed days |

Unavailable timing/efficiency remains null and does not alone block Fast. Review due
time derives from last practice plus one day for Reliable, three for Fast, seven for
Maintenance. New/Learning/Recall need practice now. Pure functions receive explicit
`now`; there are no timezone/calendar-day buckets. The review count covers timed
established stages. The active learning cohort contains at most four cases: introduced
Learning/Recall cases ordered by need then catalogue order, filled with earliest New
cases. Manual out-of-order practice introduces only that case, never a frontier.

Guided owns local context/mode controls. Its modes produce deterministic ordinary
Drill blocks with reasons, cases, task, strategy and category composition:

- Learn: Recognition Sequence for the active cohort, then Execution Sequence for
  Recall cases with established Recognition and missing execution.
- Review: up to twelve unique cases, targeting five weak, three due, two slow,
  two retention. Shortages flow to later eligible categories without duplicates.
  Separate Weighted worst blocks reflect independent Recognition/Execution needs;
  duplication across tasks requires independent weakness, apart from explicit support.
- Speed: Weighted worst Execution, at most eight Reliable/Fast/Maintenance cases,
  ordered by personal timing regression, effective efficiency and oldest execution.
- Weaknesses: at most eight cases per task; Recognition prioritizes explicit
  confusions/errors, Execution prioritizes review/effective delta/timing.
- Competition prep: established due/weak/least-recent coverage, up to twelve
  Execution cases and an optional four-case Recognition warm-up. Recognition support
  is also established; New/Learning do not enter. Recall appears as attention items.

Each Recognition block needs at least two cases; the same captured-pool group/order
support helper used by summary actions ensures validity. Equal signals use oldest
practice, catalogue order and catalogue key. Drill alone owns subsequent weighted
round selection and live execution.

Explicit Load calls Controller's shared atomic Drill-configuration operation, used
by Saved Drill and Guided. Prospective OLL/PLL Settings persist before publication;
failure preserves exact Settings and runtime state. One general busy Store blocks
Start, and configuration applies context/pool/task/strategy together. Load returns to
Practice without countdown or target and creates/updates no saved preset. Explicit
Start remains the live boundary. There is no observable curriculum Store.

Chosen: derive stages, due state, cohorts and plans from immutable histories.
Rejected: persist mastery/stage/due/progress or an adaptive session as another source
of truth. Histories already retain the evidence; a second persisted projection could
disagree and require synchronization/migrations. No schema or backup version changes.

## Completed history and catalogue review

TrainingRuntime emits one `CompletedTrainingAttempt` callback containing the
completed target, activity, mode and result, before virtual auto-reload can replace or
randomize the target. Again, resets and abandoned attempts do not emit completion.
Runtime does not write IndexedDB. Controller asks `trainingHistory.ts` to construct
a UUID/timestamped `TrainingAttempt`, appends it immediately to its separate
`trainingAttempts` Store, and saves it asynchronously. Persistence errors use the
application error path without discarding the completed result. Backup/import wait
for pending writes; JSON import refreshes the history Store. Session switching does
not replace that Store. Actual moves/results are retained; recommended algorithms
remain catalogue authority rather than duplicated historical data.

Catalogue keys in `trainingPerformance.ts` encode F2L library, case name and
position, or OLL/PLL family, Full/2-Look set and case ID. AUF/variant changes do not
split a last-layer identity. Exact solve-step targets have no catalogue key and
never silently update catalogue mastery, even for recognizable Full OLL/PLL cases.

Per-case performance uses all catalogue attempts for count and best positive move
span/case time and best STM, and the latest five (timestamp then ID) for recent
medians and delta. Invalid/nonpositive spans or case times and null deltas do not
become zero-valued PBs/efficiency.
New means no attempts; Learning means fewer than three. With at least three,
Needs review means positive recent median delta or recent median timing exceeding
best by more than 20% (Drill case time when available, otherwise move span); otherwise
the label is Practised. These are transparent practice guidance, not a formal mastery percentage.

The pure Review selector chooses uniformly among unseen cases, then lowest-count
under-practised cases (oldest first), then review cases ordered by larger median
delta, larger time-regression ratio and oldest practice. Missing metrics rank
behind available poor performance; stable catalogue order breaks remaining ties.
Maintenance chooses the least recently practised case. The current case is avoided
within the selected tier/minimum-count pool when alternatives exist, without
skipping higher-priority coverage tiers. Controller delegates the selected identity
to existing runtime selectors; performance policy never builds targets.

Random case supports all families uniformly within the selected catalogue.
F2L Random/Review retain Basic/Advanced library and position; OLL/PLL retain Settings'
Full/2-Look choice. Explicit Next review is available after catalogue completion;
Again repeats the same identity and mode. Exact practice keeps Again and its return
to Solve review, with no catalogue metrics or result-level Next review. Libraries
subscribe once to history and pass memoized metrics to cards. Review remains Training
feature logic, separate from Statistics; it adds no automatic case advancement.

## F2L catalogue thumbnails

F2L catalogue thumbnail data and rendering have separate responsibilities.

`src/cube/f2lThumbnail.ts` adapts checked-in canonical thumbnail data into an `F2lThumbnailModel` containing:

- facelet colours;
- a per-facelet `coloured` mask.

The Basic and Advanced libraries use the same model shape and presentation path.

`src/shared/ui/F2lCaseThumbnail.tsx` is the shared UI renderer. It colours facelets selected by the model and renders all others with the common muted presentation. Training (`F2LTraining.tsx`) and Statistics (`StatisticsAnalysisTables.tsx`) both reuse it; canonical thumbnail data remains owned by `src/cube/f2lThumbnail.ts`.

Rejected: Statistics depending directly on a sibling Training presentation component.
The renderer is shared presentation infrastructure, rather than Training-owned behavior.

The React renderer must not recreate Basic-versus-Advanced case logic that belongs in the domain/generated thumbnail authority.

Generated thumbnail maps are data products, not general architecture discovery entrypoints.

## Rejected alternatives

### Separate Drill runtime or physical setup Drill

A second runtime would duplicate shared targets, patterns, turns, completion,
references and persistence, allowing cube semantics to diverge. Physical setup
between every round defeats the rapid cycle; Drill resets the ephemeral virtual
case while the real smart cube only supplies turns.

### React-owned countdown or answers while solving

Countdown is lifecycle state and must cancel consistently with navigation. Runtime
owns the initial countdown through Controller's existing RAF, not a React timer or another RAF. Showing
algorithms/arrows during a case would turn recognition practice into guided
execution; answers appear only after solving or Skip.

### Saved drills in Settings or persisted DrillSession records

Settings owns singular application preferences. Saved drills are independently named
CRUD records with stable IDs and backup/import merging; hiding the collection in
Settings blurs ownership and worsens record-level merge semantics. Current pools,
strategy cursors and rounds remain ephemeral. Completed rounds already produce
TrainingAttempt records; presets store reusable configuration, never historical runs.

### Preset identity in TrainingRuntime or automatic preset updates

Loaded presets are templates, not live bindings. Runtime owns only hydrated
configuration; retaining preset identity as source-of-truth or automatically saving
selection changes would turn temporary experiments into unwanted persistent edits.
Update is explicit.

### Automatically starting preset loads

Loading chooses configuration. Start drill is the explicit countdown/runtime boundary.

### Reinterpreting saved IDs using the current catalogue

Saved IDs mean cases within their own library/position or family/Training set.
Restore that context first; current Settings/library must not reinterpret them.

### Run outcomes in presets

Preset means reusable configuration. Run outcomes remain ephemeral, with solved
rounds independently persisted as TrainingAttempt facts.

### Reveal-to-first-move as pure recognition time

Smart cubes publish registered move events, not reliable physical motion onset.
Only reveal-to-completion case time is claimed as a full observed Drill timing fact.

### Persist preferences, Timer solves or Session-scoped mastery for Training history

Settings is preference state, not historical user activity. Training attempts have
different lifecycle/meaning from Solve records and must not contaminate Timer
history/statistics. Catalogue identity is independent of Timer Session/Event
ownership, so switching Sessions cannot reset mastery. Dedicated global
`TrainingAttempt` records are the persisted boundary.

### TrainingRuntime writes IndexedDB

Rejected because live runtime orchestration must remain separate from persisted
workflows. Runtime emits completion; Controller composes TrainingHistory and storage.

### Exact solve-step practice silently updates catalogue mastery

Rejected because exact targets preserve solve-specific state/grip/slot, and F2L
targets do not necessarily identify the selected catalogue/library. All completed
exact attempts persist, but only catalogue-origin records contribute to review.

### One universal Training/Replay timeline or a second arrow interpreter

Do not merge `TrainingGuide` and `ReplayAction`: expected reference checkpoints
and confirmation progress differ from recorded physical turns, inserted grip
rotations and timestamps. A universal timeline would obscure those meanings
without a shared source of truth. Do not duplicate move-arrow interpretation in
Replay React code either; it would create a second notation/frame implementation
and allow arrows to drift. Share only cube-domain visualization and controlled
token presentation, as described in [CUBE.md](CUBE.md).

### Mirror TrainingRuntime state into AppState

Rejected because it creates two observable sources of truth and retains
high-frequency application-root rerenders. Training state belongs only to
TrainingRuntime; Controller owns routing and composition.

### One generic case-training domain object

Rejected because F2L pair/slot/protected-slot semantics and OLL/PLL stage-completion
semantics differ materially. The lifecycle is shared; domain meaning remains in
`f2lTraining.ts` and `lastLayerTraining.ts`.

### Separate OLL and PLL Controller states

Rejected:

```text
Create separate Controller states and move pipelines for F2L, OLL, and PLL.
```

Reason:

```text
Setup tracking, virtual-pattern isolation, recovery, timing, result handling, and physical cube ownership are the same lifecycle. Parallel implementations would duplicate ownership and drift.
```

### One canonical downstream state for 2-Look first looks

Rejected:

```text
Use one canonical downstream state, for example always Sune after OLL edge
orientation or always Ua after PLL corner permutation.
```

Reason:

```text
Repeated training would expose the same irrelevant stickers and allow the user
to learn one complete cube state instead of the recognition feature the 2-Look
case represents. It also fails to model the variety encountered in real Full
OLL/PLL states.
```

### Replacing CubeModel with an F2L target

Rejected:

```text
Put the selected F2L training target directly into the normal CubeModel.
```

Reason:

```text
CubeModel represents the physical/normal cube state. Replacing it with a
desired training state would desynchronize hardware state and conflate physical
state with training state.
```

Virtual Training keeps separate ephemeral state instead.

### Persist skipped attempts or a persistent DrillSession

Rejected for this pass: TrainingAttempt means a completed Training solve. Skip affects
active practice but cannot silently change that historical/mastery contract. Solved
rounds already persist independently; a durable session model needs an explicit
historical-session browsing requirement. Ephemeral outcomes satisfy current feedback.

### Continuous recognition RAF or React-calculated session policy

A reveal timestamp is sufficient for full case time; frame publication while merely
looking at a case adds work without correctness. Controller's existing RAF ticks only
solving/countdown. Summary and weak-case ranking are pure Training policy, reusable by
runtime selection and tests, not a second React state machine.

### Automatically start weak-case/repeat drills

Rejected: summary actions configure the next set. Explicit Start keeps the user in
control of when the next countdown begins.


### Personal algorithms in generated data, Settings or Saved Drill presets

Rejected: generated catalogues are repository authority, Settings is one application
preference record, and Drill presets select cases/strategy. Personal algorithms are
a separate keyed user collection applying globally to future catalogue practice.

### Persist AUF-adjusted algorithms or canonical ranks

Rejected: a live executable depends on randomized target orientation, and ranks can
change with catalogue ordering. Persist stable source/core notation and resolve the
concrete target independently, including alternate PLL recognition angles/final AUF.

### Replace canonical rank 1 or create another matcher

Rejected: recommendation and personal preference are distinct facts. Keep references
separate and reuse existing Training guide/checkpoint/reference execution machinery.

### Apply preferences to exact solve-step practice

Rejected: exact practice preserves historical state, grip, boundaries and completion
meaning rather than catalogue preference ownership.

### Multiple personal algorithms per case

Rejected for this phase: one My algorithm is the benchmark per catalogue identity;
canonical alternatives remain available without another user algorithm library.

### Recognition as zero-move Execution history or a second runtime

Rejected: identification answers are different historical facts and require answer-
driven completion. Reuse the Drill lifecycle while keeping Recognition history and
performance distinct. Cube turns cannot complete Recognition.

### Causal effectiveness or a combined mastery score

Rejected: sparse catalogue/solve observations, personal algorithm changes and broader
skill changes do not establish causality. Keep descriptive execution, recognition,
STM and timing dimensions separate; label within-run comparisons Later-round change.

## Training presentation focus and input

`cube/trainingFocus.ts` owns piece-identity focus masks shared by the 3D and 2D
renderers. F2L retains the solved first two layers, cross, centres and target pair
in colour. Irrelevant last-layer pieces, including those temporarily occupying the
target slot, are grey; the target pair stays coloured while moving. OLL retains
orientation-colour stickers only, with corners grey for the edge-orientation stage.
PLL retains permutation colours. These masks never change patterns or completion.

F2L alone opts into settled gyro grip presentation, measured directly against the
existing shared reference, including while that reference is unlocked. Exact
solve-step F2L practice keeps its saved target grip visible while the physical cube
is positioned. Reset gyro anchors a view-local reference so the current physical
pose reads as that saved grip, then follows relative pose changes from the anchor.
This view mapping is scoped to the target and does not change the shared Timer
reference, target notation, completion or historical facts. OLL/PLL retain fixed
target grips. The shared move guide projects its interpreted arrows into the
displayed grip. Static checkpoint previews retain their exact target frame.

Touch turn buttons and keyboard opt-in provide disconnected practice through the
existing Controller move route. Their notation is converted from the target
Training frame into cube-frame moves once, at the Controller boundary. They do
not create another cube model. In Single setup mode, the view and setup tracker
follow that existing model even without hardware or keyboard opt-in: touch turns
are a valid input source. Hardware availability controls physical sync, not
pattern-based setup progress. Gating setup on Bluetooth/keyboard was rejected
because it left visible touch controls unable to reach Ready. Recognition
uses answer choices and needs no hardware input.

Rejected: forced inter-round countdowns with disappearing results, and recovery
available only before the first turn. These prevent meaningful feedback review
and leave a mistaken attempt with no recovery except abandoning the run. Results
now wait for the user; Retry/Skip remain runtime-owned actions. Independent
Training gyro calibration is rejected because it could disagree with the shared
physical reference. Visual masks cannot replace sticker state or weaken completion.
