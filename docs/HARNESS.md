# Harness

Status: proposal.

Scope: the layer that stops environment failures from being re-solved by hand.
Not a procedure manual — procedures live in scripts and CI.

## Principle

`AGENTS.md` carries invariants only, one line each. Anything checkable becomes a
program in `pnpm check`; anything else becomes a script or a page under `docs/`.
A hook may call such a program and must not carry policy of its own.

## Context

On 2026-12-13 a leaked desktop host held a session's `flock` and blocked work.
Two defects, one remedy: the host outlives its parent (upstream); the smoke
instance is started by hand and never owned (ours); the remedy applied was
prose shell.

## Constraints

- No portable parent-death mechanism exists — Windows uses a kill-on-close Job
  Object, POSIX `PR_SET_PDEATHSIG` reaches direct children only, and Node
  exposes neither ([patterns](https://github.com/jlevy/tbd/blob/f356208dc54b0fd3649b1d2f366a18f63460f9b4/packages/tbd/docs/guidelines/electron-app-development-patterns.md),
  [lesson](https://github.com/daintreehq/daintree/blob/f4d6978b88e48d40c9fbab5ea49c67ceb21e8131/.lessons/8786.md)).
  A spawned process cannot be assumed to die with its parent.
- A stale pid may have been reused, and signalling it is unrecoverable. A pid
  therefore never identifies a process on its own; identity is the record's
  `startedAt` against the process start time, which needs one OS adapter and is
  unverifiable when that adapter cannot answer.
- DSH hooks exist but need a per-profile install with exact-version peers
  ([guide](https://raw.githubusercontent.com/sandbaseai/deepseek-harness-handbook/refs/heads/main/docs/en/plugin-development/install-claude-code-hooks-bridge.md)),
  so a repository cannot rely on them. CI is the guarantee.
- Instruction files are loaded whole, so their length competes with their rules;
  published guidance puts the ceiling near two pages
  ([spec](https://www.morphllm.com/agents-md-guide)) and `AGENTS.md` is at four.

## Instance records

A record states intent, not life. The endpoint and the recorded process are two
independent observations, and neither alone authorizes a signal:

| endpoint | recorded process | state | action |
| --- | --- | --- | --- |
| answers | start time matches `startedAt` | **live** | `down` may stop it |
| answers | mismatched, unverifiable, or dead | **orphaned** | keep the record, report, **never signal** |
| silent | start time matches `startedAt` | **hung** | `down --force` escalates TERM → KILL |
| silent | mismatched or unverifiable | **unknown** | drop the record, **never signal** |
| silent | dead | **stale** | drop the record |

- Signal only live or hung. Unverifiable identity is never a licence to signal.
- Only live or hung states block `up`. An orphaned record blocks nothing — it is not
  ours to manage — but it is kept, because deleting it would hide the very leak
  this exists to surface. It clears with `--forget` after a human looks.
- No heartbeat and no supervisor: the writer is exactly the process that gets
  force-quit.
- Stop by process group, then confirm by port. While identity still holds, a
  surviving port means the recorded pid can be signalled directly, which
  removes any need to know whether `dsh` detached itself.
- A boot that reports no URL is killed the same way and leaves no record.

## Work

1. `scripts/instance.mjs` plus `scripts/lib/proc.mjs` — `up` / `ls` / `down`,
   run record, port probe, and the start-time identity check with one backend
   per OS and `null` when unavailable. This closes the incident class; 2–4 are
   hardening.
2. Portability lint — fenced blocks carry a language tag; `ps` / `lsof` confined
   to one adapter.
3. Three-OS `tooling` CI job — makes "cross-platform" a checked property.
4. `node --test lib-test/test` — replaces a glob that breaks on Windows.

Not now: PR state machine, gate report, line budget, foreign-instance reaping,
committed hook files.

Item 1 lands with four lines in `AGENTS.md`, the only invariant an agent needs
before touching a machine:

```md
## Environment

Test instances are started and stopped by `pnpm instance`, which records and
reaps them. Leftovers outside the repository are reported by `pnpm doctor`;
never kill what this repository did not start, and never delete a `session.lock`.
```

## Adding to this

`AGENTS.md` gains a rule only for an invariant that fails silently, and a second
incident of the same class must merge or remove one existing rule. A check that
cannot fail is not added. Specification beyond a table belongs in `docs/`.
