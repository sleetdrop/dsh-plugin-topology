# DSH Upgrade Guide

This plugin tracks DeepSeek Harness rc releases. DSH is in early-stage rapid
development — every upgrade may break different things in unpredictable ways.
This document provides orientation, not a checklist. Adapt freely.

## Orientation

**Instrumentation strategy (2026-11)**: this plugin exists to *observe the
assembly itself* — a runtime-global view of the live Cordis fiber tree and its
service dependency graph. That requires reading Cordis internals that are not
part of its stable public API, and that is a **deliberate design commitment,
not a risk to be engineered around**. We follow the installed `@deepseek-ai/cordis`
version closely and absorb its internal reworks as a normal maintenance cost —
each reshuffle of `root.registry` / `root.reflect.store` / fiber fields lands as
a small `snapshot()` patch, with the exact field mapping recorded in the
Historical Breakages table below. No isolation layer is maintained between
`snapshot()` and Cordis internals: a facade would not prevent the field renames
(it still must name them), and today the reads already live in one method, so
the cheapest future-churn insurance is keeping the mapping notes current, not
adding indirection.

**What this plugin touches in DSH**: Cordis internals (`root.registry`,
`root.reflect.store`, fiber fields) for snapshot; `dsh-typert-protocol` for
host and client Remote descriptors; `dsh-tools` for tool registration;
`dsh-client-ui-*` packages for the browser panel. Any of these surfaces can
change between releases.

**Where to look when things break**: TypeScript errors from `pnpm install`
(prepare script) or `pnpm run build` are the primary signal. DSH does not
maintain a changelog — the type definitions in
`node_modules/@deepseek-ai/<pkg>/lib/types/` are the most reliable source of
truth for what changed. Read them directly rather than guessing.

**Two codec files**: Both `src/client/remote-client.ts` (client-side Remote
contribution) and `src/typert.ts` (host-side typert manifest) carry
`TypertCodec` descriptors. The host manifest has no compile-time type checking
against `TypertCodec`, so it can silently drift. Always check both when codec
types change.

**Cordis internals stay an operational caution**: because `snapshot()` reads
non-public Cordis APIs (by design — see the strategy note above), an internal
change can in principle corrupt snapshot *output* at runtime even when the build
passes clean. The insulating good news is that field renames/removals surface as
bare `TS2339` errors (`fiber.store`, `impl.fiber` did in 4.1.0). Still, after any
cordis bump, verify snapshot output even if the build passes clean.

**Theme tokens are silent risks too**: the panel styles itself against DSH
design tokens, and a token that does not exist just resolves to whatever
fallback the declaration carries — no error, no warning, no type check. Names
are easy to guess wrong; `--dsw-surface`, `--dsw-text-primary` and
`--dsw-border` do not exist, while the real families are
`--dsw-alias-bg-layer-1/2/3`, `--dsw-alias-label-primary/secondary/tertiary`,
and `--dsw-alias-border-l1..l4`. When touching any `src/client/*.css`, audit
every `var(--dsw-*)` against what the installed `dsh-client-ui-theme` actually
declares (its bundle also contains a `name: "--dsw-…"` token list). Check both
themes: a stale light fallback only shows up in dark, and vice versa.

## Compatibility Tracking

Three places must stay in sync after every upgrade:

1. `package.json` — peer/dev dependency versions
2. `README.md` — "Current release targets…" paragraph + compatibility table
3. `docs/RELEASING.md` — tag policy table

The compatibility table's Notes column should record *what broke and how it was
fixed*, not just version numbers. This is institutional memory for future
upgrades.

## Verification Before Publish

`typecheck` → `build` → `test` must all pass. Then smoke-test with a live
profile (`dsh --profile pt-test --no-open --port 0`) before publishing. The
user verifies interactively; do not publish without their confirmation.

After building, confirm the client bundle externals are still minimal:
```sh
grep -oE 'require\("[^"]+"\)' lib/client.js | sort -u
```
Only platform-module rows should appear.

## Within-line rc drift

Users can sit on any rc of a line (0.2.1-rc.5) while the compat row records a
different rc of the same line (0.2.1-rc.2) — the peer range admits both, only
one is validated. The cheapest truthful response is the sandbox harness
(`node scripts/validate-dsh.mjs --dsh <rc> --plugin .`, see
[COMPAT-LINES.md](COMPAT-LINES.md)): it assembles the exact DSH release from
npm and probes the built plugin end to end. Green → the report is
environmental (profile mismatch is the first suspect); red → patch release.
Audit every in-line drift below even when nothing broke — that is the
evidence the next "is rc.N validated?" question needs.

## Lifecycle states and optional-service followers

`snapshot()` records every fiber's lifecycle state. Since the execution-host
work, DSH's tool plugins follow the optional `execHosts` service with
`ctx.inject(["execHosts"], …)`: each preset/agent scope mounts one such
follower, and it stays PENDING until that scope needs an execution host. Those
followers are a normal state, not a broken dependency — the tool itself keeps
running through its ACTIVE instance.

0.10.0 therefore classifies every unresolved inject instead of counting them
all as failures:

| Kind | Meaning |
| --- | --- |
| `missing` | an ACTIVE/FAILED fiber whose provider is absent — a real gap |
| `waiting` | a PENDING/LOADING plugin with no ACTIVE instance — not running |
| `idle` | a PENDING scoped mount whose owning plugin (Loader entry, else Cordis runtime) already runs elsewhere — an optional-service follower |

DISPOSED/UNLOADING fibers are ignored. A merged render node aggregates its
members' rows by service and kind. The identity rule and its one known blind
spot (a globally running plugin with a genuinely broken scoped mount reads as
`idle`) are recorded in README "Known Limitations".

## Historical Breakages

| From → To | What Broke | How It Was Fixed |
|-----------|-----------|-----------------|
| 0.1.2-rc.1 → 0.1.5-rc.1 | Nothing | Pure dependency refresh |
| 0.1.5-rc.3 → 0.1.7-rc.2 | `TypertCodec.schema` → `create: () => TypertSchema` factory | Wrapped zod schemas in `create: () => schema` in both `src/client/remote-client.ts` and `src/typert.ts` |
| 0.1.7-rc.2 → 0.2.0-rc.2 | Nothing | Pure dependency refresh, despite the minor-version jump |
| 0.2.0-rc.2 → 0.2.1-rc.2 | Nothing (typecheck/build/test green) | DSH peer refresh; the installed app is 0.2.1-rc.2 (npm `latest` still 0.2.0-rc.2). `@deepseek-ai/dsh-invariants` has no 0.2.1-rc.2 release and stays 0.2.0-rc.2, recorded as an explicit `check-compat` exception. |
| 0.2.1-rc.2 → 0.2.1-rc.5 | Nothing. In-line drift audit: only `dsh-client-ui-sidebar` (panel pins + More menu, additive contract), `dsh-api-remotes` (analytics event schemas), `dsh-client-ui-primitives` (Tooltip/Menu additions) and the web-app assembly (new `dsh-client-ui-entry-customization` region plugin) changed; host packages and the client-modules loader are byte-identical apart from the build commit hash. Validated end to end with the sandbox harness (`validate-dsh.mjs`) against `0.2.1-rc.5`. | No code change; the `0.9.2` compat release records the re-validation and pins peers to `^0.2.1-rc.5`. |
| 0.2.1-rc.2 → 0.2.2-rc.1 | Cordis internals reworked: `Fiber.store` → `Fiber.committed`, `Impl.fiber` dropped | `snapshot()` reads cordis internals, so the two renamed fields surfaced as bare TS `2339` errors in `src/index.ts`. `Fiber.store?.[name]` (inject snapshot) → `Fiber.committed?.[name]`; `impl.fiber` (provider fiber) → `impl.ctx.fiber`. `Fiber.committed` retains required impls through dependent teardown, matching the old `store` semantics; the new `Impl.dependents` set (fibers retaining an impl during teardown) is not the snapshot source for a providing fiber — `committed` and `impl.ctx.fiber` are. Note `@deepseek-ai/cordis` is now `4.1.0` while the dsh packages are all `0.2.2-rc.1` — the registry `next` on `cordis` is alpha, so the cordis pin resolves from the installed app, not the tag. |
| 0.2.2-rc.1 → 0.2.2-rc.2 | Nothing. In-line rc audit: the release's 23 upgrade guides cover account, forge, PTC, terminal, CUA, web-search, session and desktop-window surfaces; none touch the Cordis internals `snapshot()` reads, `dsh-typert-protocol`, `dsh-tools`, the client slot contract, or the `--dsw-*` theme tokens. `@deepseek-ai/cordis` stays `4.1.0`. | No code change. Validated end to end with the sandbox harness against the published `0.9.1` artifact (`--plugin @sleetdrop/dsh-plugin-topology@0.9.1`): boot graph, bundle 200, sidebar row, page rendered (33 SVGs), console clean. No release: `0.9.1` has no `engines.dsh` and its peer range already admits rc.2, so the row stays `0.2.2-rc.1` as the release's declared point; `0.9.3`, when it ships, will declare the then-current line head and therefore no longer admit rc.1. |
| 0.2.2-rc.2 → 0.2.2-rc.4 | Nothing. rc.3 is a feature rc (experimental DeepSeek chat-import plugin, client module-metadata capability, loader YAML 1.2, HMR `pluginEvents/follow`); its 12 upgrade guides plus rc.4's 19 change no surface this plugin uses. The client face exports no `Config` schema and `apply(ctx)` ignores the new `SyncedConfig` argument, so the HMR config handoff is a no-op here; the shipped `clientBundle` preset in rc.3/rc.4 still emits `load({id, factory})` — the same registration shape this repo vendors — so no bundle rebuild is required yet. rc.4 is two fixes (model-response handling, LiveShare). `@deepseek-ai/cordis` stays `4.1.0`. | No code change. Validated end to end with the published `0.9.1` artifact on both rc.3 and rc.4: boot graph, bundle 200, sidebar row, page rendered (33 SVGs), console clean. No release: `0.9.1`'s peer range admits both, and DSH npm `latest` is still rc.1, so a release declaring rc.3 would lock out the default install path for no functional gain. Revisit the vendored client preset when the shipped one emits `meta`. |
| 0.2.2-rc.4 → 0.2.2-rc.5 | Nothing. rc.5 routes DeepSeek-model web search through server-side search; its three upgrade guides cover forge failure codes, search-provider defaults and the `workspace-write` boundary — none touch a surface this plugin uses. `@deepseek-ai/cordis` stays `4.1.0`, and the shipped client `clientBundle` preset still emits `load({id, factory})`. DSH moved `latest` to rc.5 in this release. | No code change. Validated end to end with the published `0.9.1` artifact: boot graph, bundle 200, sidebar row, page rendered (33 SVGs), console clean. The peer range admits rc.5, so this is compatibility-neutral; a metadata-only `0.9.3` declaring `>=0.2.2-rc.5` would now be safe (it no longer locks out the npm default channel) and is the natural place to land `engines.dsh`. |
| 0.2.2-rc.5 → 0.3.0-rc.1 | Cordis `4.2.0` removes `ctx.root` (`ctx[Context.root]` replaces it) and bumps include/loader/timer; the Web/Desktop client runs React 19.3 and compiles against `@types/react` 19; `ui-slots`/`ui-primitives`/`ui-dockkit` become `immediately` dynamic plugin packages (package-root specifiers keep working, pinned by upstream tests); Slot standard props gain `useTheme` and the responsive/document hooks. This plugin read the DOM theme carriers directly and built no Slot props by hand, so only the `ctx.root` rename and the React 19 ref types reached it. | `snapshot()` now reads `this.ctx[Context.root]`; the two DOM ref props widened to `RefObject<T | null>`; dev peers moved to `0.3.0-rc.1` / `cordis@^4.2.0` and React `^19.3.1` / `@types/react ~19.3`. Validated end to end with the sandbox harness on `0.3.0-rc.1`: boot graph, bundle 200, sidebar row, page rendered (33 SVGs), console clean. No client-bundle rebuild needed: the shipped preset still registers `load({id, factory})`. |

| 0.3.0-rc.4 → 0.4.0-rc.1 | Cordis `4.3.0` moves associated service keys from `.` to `:` (`remote:<namespace>`); the old dotted form is normalized at runtime only as a transitional compatibility layer. The rest of the 0.4.0 line changes tool-registry selection (native/PTC registries) and moves the timer service to `std:timer`. This plugin uses only the associated-key surface: its no-inject read of `remote.pluginTopology`. | Changed that lookup to `ctx.get('remote:pluginTopology')` (property access `ctx.remote.pluginTopology` is unchanged); refreshed peers/dev onto `0.4.0-rc.1` / `cordis@^4.3.0` and `engines.dsh` to `>=0.4.0-rc.1 <0.4.1-0`. No snapshot, slot, typert or theme-token change was needed. Validated with `pnpm check` (63 tests) and `node scripts/validate-dsh.mjs --dsh 0.4.0-rc.1 --plugin .`: boot graph, bundle 200, sidebar row, page rendered (34 SVGs), console clean. For the 0.10.0 native-freeze class: Cordis 4.3.0 still has the root fiber self-cycle, and the 0.10.1 visited-set guard plus its unnamed-fiber regression test are unchanged and passing; a CLI-booted copy of the Desktop profile's bundle set (desktop-host, multi-folder, auto-review, forge) rendered the page with 475 plugins / 697 dependencies / 25 idle mounts and no freeze. |

Add entries as they occur. Patterns emerge over time; premature generalization
does not.
