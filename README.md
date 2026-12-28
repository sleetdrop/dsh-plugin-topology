# @sleetdrop/dsh-plugin-topology

[![CI](https://github.com/sleetdrop/dsh-plugin-topology/actions/workflows/ci.yml/badge.svg)](https://github.com/sleetdrop/dsh-plugin-topology/actions/workflows/ci.yml)

Plugin dependency graph inspector for DeepSeek Harness. It snapshots the live
Cordis plugin fiber tree into a plugin/service bipartite graph, derives
graph-theory metrics, and renders it as JSON, Graphviz DOT, or SVG.

One installable bundle ships three surfaces:

- **host service** (`@sleetdrop/dsh-plugin-topology`): a `TypertRemoteService`
  exposing `analyze()` and `render()` over the gateway.
- **host tool** (`@sleetdrop/dsh-plugin-topology/tool`): the model-facing
  `graph_render` tool, registering on `ctx.tools`.
- **browser surface** (`dsh.client`): a global page reachable from the sidebar's
  panel list that renders the graph, metrics, legend, unresolved/idle dependency log,
  and pan/zoom + format downloads.

## Install

```sh
# From the npm registry (prebuilt lib/, no build permission needed):
dsh plugin --profile <name> add @sleetdrop/dsh-plugin-topology

# From a local checkout:
git clone https://github.com/sleetdrop/dsh-plugin-topology.git
cd dsh-plugin-topology && pnpm install && pnpm build
dsh plugin --profile <name> add ./dsh-plugin-topology
```

The bundle patch mounts the host service row and the `graph_render` tool row.
The tool row can live in the profile patch instead — a deployment that prefers
per-session placement may remove it from `cordis.patch.yml` and add it to its
agent preset.

## Model Experience

The `graph_render` tool serializes the running instance's plugin dependency
graph as one document:

- `json` — a NetworkX-compatible node-link graph whose nodes carry graph-theory
  metrics (in/out degree, degree/betweenness/eigenvector centrality, page-rank)
  and whose `graph` object carries global metrics (density, strongly connected
  components, `isDag`, diameter).
- `dot` — Graphviz source for layout via any Graphviz tool.
- `svg` — a Graphviz-rendered SVG, with isolated plugins composed beside the
  main graph.

For `dot` or `svg`, write the returned content to a file with the write tool to
produce a shareable artifact. Use `json` to inspect or analyze the assembly.

## Screenshots

The page renders the live plugin/service topology as a zoomable Graphviz
graph, with metrics, a color legend, and a dependency-health table that separates real gaps from idle mounts. The
same view is localized through the harness locale dictionaries:

- [Chinese (zh_CN)](docs/screenshots/panel-zh_CN.png)
- [English (en_US)](docs/screenshots/panel-en_US.png)

## Browser page

The entry is a global-panel row in the sidebar (`sidebar.panellist`), visible
with or without a selected session — the topology is runtime-global and needs
no session context. The row addresses the `main` panel keyed `plugin-topology`,
so the view occupies the center column under the harness's page chrome (on
macOS it clears the window's traffic-light strip); leaving it is ordinary
sidebar navigation, exactly like the Plugins page, with no window controls of
its own. Same-named plugin instances merge into one node; each node's label
carries the instance creation ordinals in brackets (`timer[1,9,23]`), assigned
at startup and meaningful only within that run.

### Node inspection

The SVG renders inline, so the graph is interactive without baking anything
into the export — a downloaded SVG still opens clean in any viewer.

- **Hover** raises a light ring on the node, nothing else.
- **Click** selects the node and opens a fixed inspector on the right (360px
  with a selection, 300px as an empty hint rail, collapsible to 40px). It shows
  the fiber `state`, module `source`, and two independently scrolling sections:
  `→ Dependencies` and `← Dependents`.
  Each row carries a state dot, the instance ordinals, and the mediating
  service(s); clicking a row selects and flies to that target.
- **The inspector header** links the name to npm and carries `Frame all` per
  direction, collapse, and close. A local filter narrows both sections by name
  or service and shows `matching / total`; it never changes the graph
  highlight. Section heights follow their row counts, so one direction cannot
  push the other out of view.
- **Breadcrumb + history**: the canvas keeps the visited path (`… / current`)
  at the top left. There is no leading "Overview" crumb: fitting the whole graph
  belongs to the zoom control, and a mode switch inside a path read like a
  reset. `←`, `Backspace` or `⌘[` returns to the previous selection; the
  breadcrumb segments are clickable.
- **Off-screen chips**: up to three far endpoints are surfaced at the padded
  viewport border; clicking one selects it.
- **Search**: `/` focuses the page-header search; it matches plugin names and
  services. Selecting a service opens the service inspector: providers,
  consumers, bus factor, critical/single-provider status, and the creation
  ordinals of both sides; clicking a row selects the plugin.
- **Startup timeline**: a creation-ordinal strip under the inspector header.
  Every mark is the same 2px hairline: charcoal selected, indigo dependencies,
  ochre dependents; no background band or separator. The strip itself is
  static — 2px marks are too small to aim at — so hovering or focusing a
  dependency/dependent row in the inspector pulses the matching mark on the
  selected blink's 500ms rhythm and highlights its graph edge; the pulse repeats
  until the pointer or focus leaves, and clicking the row selects it. The x-axis carries
  creation order, so a dependency to the right of the selected mark is simply a
  provider created later; there is no separate deferred state. There is no
  density background. After a 320ms attention delay, the selected hairlines
  blink twice at a 500ms cursor interval when the selection changes (disabled
  under reduced motion).
- **Color language**: red is reserved for real failures (FAILED, missing or
  waiting providers with no ACTIVE instance) and the node/table outline that
  flags them; idle PENDING mounts get a dashed neutral outline. ACTIVE is
  green, FAILED red, LOADING/UNLOADING blue, PENDING neutral; indigo means
  dependency (upstream) and ochre means dependent (downstream); creation order
  is the timeline's x-axis, so later dependencies need no separate state or
  colour. Cordis deferred loading is normal, not an error — that is why idle
  mounts are reported apart from unresolved dependencies.
- **Dependency health rows**: the table separates `missing` (an ACTIVE/FAILED
  fiber with no provider), `waiting` (a PENDING plugin with no ACTIVE instance)
  and `idle` (a PENDING scoped mount whose plugin already runs elsewhere — the
  normal form of an optional-service follower such as an execution host). Idle
  rows are muted, not red; the plugin cell still locates the node.

Degree counts are read from the rendered SVG rather than the raw snapshot, so a
merged node reports the edges actually drawn after the projection collapses
same-named instances.

The client injects `remote` (the gateway ClientRemote service) and self-mounts
its own `pluginTopology` Remote contribution, so it does not require editing
the host assembly's contribution list.

## Compatibility

The plugin uses its **own independent semantic version** — it does not mirror
the DeepSeek Harness version. New plugin features and bugfixes bump the plugin
version on their own schedule, independent of which DSH release it targets.
The table below maps each plugin version to the DSH release it was validated
against, so pick the plugin version whose target DSH matches your harness.

Current release targets DeepSeek Harness `0.4.0-rc.1`; the `peerDependencies`
pin the client packages and `@deepseek-ai/cordis@^4.3.0` the snapshot reads
through. The 0.1.2 rc line removed the old `dsh-client-runtime` browser runtime:
the client now runs on the Cordis `Context` augmented by the shell baseline
renderer (`dsh-client-ui-renderer` → `ctx.slots`), `dsh-client-store`
(`defineStore`), `dsh-client-locale` (`ctx.locale`), and `dsh-api-remotes`
(`ctx.remote`). The service reads Cordis internals (`ctx[Context.root].registry`,
`root.reflect.store`, fiber fields) to observe the assembly itself — those
surfaces are deliberately not part of the stable public API, so pick a plugin
version whose target DSH matches your harness, and verify the installed harness
satisfies the peer ranges before enabling the tool or page.

DSH itself has no beta channel — it publishes `alpha` then `rc`. Follow its
`next` dist-tag: `latest` is not a dependable pointer across the suite, because
the individual `@deepseek-ai/dsh-*` packages leave it on an older prerelease
rather than moving it with `next`. This plugin adapts to stable DSH `rc`
releases only and skips the fast-moving `alpha` line.

Each row states the exact DSH release the plugin version was validated
against. A later rc of the same line (e.g. `0.2.1-rc.5` when the row says
`0.2.1-rc.2`) still installs — peer ranges are line-shaped — but it is only
"validated" when the row or the
[upgrade audit](docs/DSH-UPGRADE.md) says so. Older lines keep a maintained
version on their compat branch, validated by the sandbox harness
(`node scripts/validate-dsh.mjs --dsh <rc> --plugin .`, see
[docs/COMPAT-LINES.md](docs/COMPAT-LINES.md)). When in doubt, install the
plugin version whose row matches your harness, and re-read the row after
upgrading your harness: a new DSH line means a new plugin version. Maintained
older lines also carry a `dsh-<line>` dist-tag (e.g. `dsh-0.2.1`), so `latest`
stays on the newest line; installing the exact version from the row is always
a safe choice.

Releases declare their line in `engines.dsh` (for example
`>=0.4.0-rc.1 <0.4.1-0`). The harness evaluates that one range on its own, so a
caret range cannot accidentally admit the next line's stable release;
`peerDependencies` document the packages the build compiles against. The table
lists every maintained line's releases; the row for the current `package.json`
version is the current release, and rows below it came from a compat branch.

| Plugin version (Git + npm) | Targets DSH harness | Notes |
| --- | --- | --- |
| `0.1.0` | `0.1.1-rc.2` | Old `dsh-client-runtime` browser model (frozen). |
| `0.2.0` | `0.1.2-rc.1` | Cordis-Context browser model; client-runtime removed. |
| `0.3.0` | `0.1.5-rc.1` | Dependency refresh for DSH 0.1.5-rc.1; no code changes required. |
| `0.3.1` | `0.1.5-rc.3` | Peer refresh to DSH 0.1.5-rc.3 (same 0.1.5 rc line). |
| `0.4.0` | `0.1.7-rc.2` | TypertCodec API migration (`schema` → `create`); cordis ^4.0.4. |
| `0.5.0` | `0.2.0-rc.2` | Node detail popover + direction-scoped dependency highlight; panel colors rebound to the real DSH theme tokens (dark theme). The peer refresh to DSH 0.2.0-rc.2 needed no source changes of its own. |
| `0.6.0` | `0.2.0-rc.2` | Right-side inspector (collapsible, independently scrolling dependency/dependent sections, local filter, proportional heights), breadcrumb history, off-screen chips, plugin/service search, arrow-based direction. Quality gates: CI, drift checks, locale/inspector-model tests. No DSH source changes. |
| `0.7.0` | `0.2.1-rc.2` | Service inspector, missing services, startup timeline; live topology doctor (loaded-only). DSH peer refresh to 0.2.1-rc.2; quality gates unchanged. |
| `0.8.0` | `0.2.1-rc.2` | Global topology page on the DSH layout/primitives; official controls/icons; semantic tokens; inspector/search/export refresh; static 2px startup timeline with row-driven hover pulses, selected blink and merged-group expansion. No DSH peer change. |
| `0.9.0` | `0.2.1-rc.2` | Breaking: the model tool is renamed `graph_render` — the dotted `graph.render` was rejected by the provider (`INVALID_REQUEST`) and broke every session. Also stops the mass opacity transition that flashed the desktop window, and gives each node a subtle fill (`#f1f3f5`) so it reads as a pill instead of a bare outline. |
| `0.9.1` | `0.2.2-rc.1` | DSH compat: the installed harness moved to rc `0.2.2`, whose `@deepseek-ai/cordis` is now `4.1.0`. Cordis `4.1.0` reworked its internals: `Fiber.store` (the inject snapshot) was renamed to `Fiber.committed`, and `Impl` dropped its `fiber` field (the provider fiber now lives at `Impl.ctx.fiber`). `snapshot()` was updated to both; the only other change is the peer/dev refresh onto the `0.2.2-rc.1` / `cordis@^4.1.0` line. |
| `0.9.2` | `0.2.1-rc.5` | Compat line re-validation (`compat/dsh-0.2.1.x`): the 0.2.1 line's later rcs audited (additive client changes only) and validated end to end with `scripts/validate-dsh.mjs`; no code change, peers refreshed to `^0.2.1-rc.5`, published under the `dsh-0.2.1` tag so `latest` stays on the newest line. |
| `0.9.3` | `0.3.0-rc.1` | DSH compat: the 0.3.0 line moved `@deepseek-ai/cordis` to `4.2.0`, which removes `ctx.root` (now `ctx[Context.root]`); the Web/Desktop client runs React 19.3, so the client compiles against `@types/react` 19 and the two DOM ref props widen to `RefObject<T | null>`. Peers/dev refreshed onto the `0.3.0-rc.1` / `cordis@^4.2.0` line; `engines.dsh` tightened to `>=0.3.0-rc.1 <0.3.1-0` (0.9.1 no longer admits the 0.3 line). |
| `0.10.0` | `0.3.0-rc.1` | Dependency-health model: unresolved entries are classified `missing` (no provider for an ACTIVE/FAILED fiber), `waiting` (a PENDING plugin with no ACTIVE instance) and `idle` (a PENDING scoped mount whose plugin runs elsewhere — the normal form of an optional-service follower such as `execHosts`). The metric strip, table, inspector badges, Graphviz styling and JSON export all separate idle mounts from real gaps. No DSH peer change. |
| `0.10.1` | `0.3.0-rc.1` | Fixes a host freeze: the idle owner-identity walk followed the root fiber's parent cycle forever when a plugin had no name or Loader entry, blocking the event loop the first time the page analyzed the assembly. The walk now carries a visited set. No DSH peer change. |
| `0.10.2` | `0.4.0-rc.1` | DSH 0.4 compat: Cordis `4.3.0` uses colon-separated associated service keys (`remote:<namespace>`), so the plugin's no-inject lookup moves from `remote.pluginTopology` to `remote:pluginTopology`. Peers/dev refreshed onto the `0.4.0-rc.1` / `cordis@^4.3.0` line; `engines.dsh` tightened to `>=0.4.0-rc.1 <0.4.1-0`. |

## Known Limitations

- **Idle classification is heuristic.** A PENDING fiber is reported as `idle`
  when its owning plugin (Loader entry, else Cordis runtime) already has an
  ACTIVE instance elsewhere. That is exactly the optional-service follower
  shape (`ctx.inject(["execHosts"], …)`), but a genuinely broken per-scope
  mount of a plugin that also runs globally would be reported as idle rather
  than waiting.
- This plugin deliberately reads Cordis internals (`root.registry`,
  `root.reflect.store`, fiber fields) to observe the live assembly itself —
  that is the point of the project, and those internal surfaces are not part of
  Cordis's stable public API. A future Cordis that reshapes them breaks
  `snapshot()` and we follow the installed Cordis version with each upgrade
  rather than shimming around it; the breakage surfaces as a bare type error and
  the field mapping is logged in `docs/DSH-UPGRADE.md`.
- The browser page requires a web profile (the `--patch` overlay covers only
  the node half).
- Same-named instances merge in the display graph; per-instance identity stays
  available in the JSON export and the complete downloadable DOT.

## Development

```sh
pnpm install
pnpm check   # CI-equivalent: typecheck, build, tests, drift, pack, compat
```

`pnpm check` includes the deterministic drift checks (orphaned `lib/`, client
externals, DSH theme tokens, package payload, README/RELEASING/peer
compatibility) and the locale/inspector model tests; CI runs the same matrix on
Node 22 and 24.

The `dsh.client` browser bundle inlines everything except the shell's frozen
platform-module rows it requires (`react`, `react/jsx-runtime`,
`@deepseek-ai/dsh-client-store`, and `@deepseek-ai/dsh-client-ui-primitives`),
which every supported harness shell serves. `scripts/check-client-externals.mjs`
fails `pnpm check` if the bundle requires anything else.

See [NEXT-STEPS.md](NEXT-STEPS.md) for planned renderer improvements and
[docs/QUALITY.md](https://github.com/sleetdrop/dsh-plugin-topology/blob/main/docs/QUALITY.md) for the quality/drift workstream.

## Publishing

The full end-to-end release checklist (version bump → build/test → commit/tag →
headless + browser smoke → publish) is in [`docs/RELEASING.md`](docs/RELEASING.md).
The final publish requires an interactive OTP, so it is run by hand. A portable
helper script handles the registry/login guards, publish, and verification:

```sh
./scripts/publish.sh   # prompts for login (if needed) and OTP
```

`prepublishOnly` runs `pnpm check` (the CI-equivalent gate). `publishConfig` pins `access:
public` and the `registry.npmjs.org` target. If `npm publish` fails with an
`EPERM` from the npm cache (`root-owned files`), either fix the cache once
(`sudo chown -R $(id -u):$(id -g) ~/.npm`) or publish through pnpm, whose
store avoids the npm cache entirely:

```sh
pnpm publish                    # same prepublishOnly gate, pnpm store
```

`files` ships `lib/`, `cordis.patch.yml`, `overlay.example.yml`, and
`NEXT-STEPS.md`; npm adds README and LICENSE automatically.

## License

[MIT](LICENSE)
