/**
 * Read-only snapshot of the runtime plugin service dependency graph.
 *
 * `snapshot()` reads the live Cordis registry and reflect store and projects
 * them into a JSON-safe bipartite graph without mutating the runtime. The
 * graph carries the fiber tree (plugin parent pointers) alongside the
 * inject/provide service edges, so the assembly hierarchy and the dependency
 * topology are both visible in one capture. Isolation scopes are preserved as
 * per-service scope discriminators, and a declared inject with no active
 * provider is reported as unresolved instead of a dangling edge.
 *
 * The deep reads here reach into Cordis internals that are not part of its
 * stable public API (`ctx[Context.root].registry`, `root.reflect.store`, fiber fields).
 * They are gated on a pinned `@deepseek-ai/cordis` peer range (see README
 * "Compatibility"); a Cordis that reshapes these surfaces breaks this
 * projection instead of degrading silently.
 *
 * @module @sleetdrop/dsh-plugin-topology
 */

import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Graphviz } from '@hpcc-js/wasm-graphviz'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from 'zod'
import { analyzeGraph } from './metrics.ts'
import { composeGraphvizSvgs, DARK_PALETTE, isolatedNodes, LIGHT_PALETTE, renderCompleteDot, renderDot, renderIsolatedDot, renderJson, type DotPalette } from './render.ts'
import type {
  PluginState,
  Rankdir,
  RenderFormat,
  TopologyAnalysis,
  TopologyEdge,
  TopologyGraph,
  TopologyNode,
  UnresolvedDependency,
} from './types.ts'

export type * from './types.ts'
export { analyzeGraph, collapse } from './metrics.ts'
export { composeGraphvizSvgs, isolatedNodes, nodeLink, renderCompleteDot, renderDot, renderIsolatedDot, renderJson } from './render.ts'
export type { NodeLinkEdge, NodeLinkGraph, NodeLinkNode } from './render.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    pluginTopology: PluginTopologyService
  }
}

/** Map a Cordis fiber state number to its stable name. */
function fiberStateName(state: number): PluginState {
  switch (state) {
    case 0: return 'PENDING'
    case 1: return 'LOADING'
    case 2: return 'ACTIVE'
    case 3: return 'FAILED'
    case 4: return 'DISPOSED'
    default: return 'UNLOADING'
  }
}

/** Read-only projection of the runtime service dependency graph. */
export class PluginTopologyService extends TypertRemoteService {
  private graphvizPromise: Promise<Graphviz> | undefined

  constructor(ctx: Context) {
    super(ctx, 'pluginTopology')
  }

  /**
   * Capture the current runtime topology without mutating it.
   * @returns a JSON-safe bipartite graph of plugins and services.
   */
  snapshot(): TopologyGraph {
    const root = this.ctx[Context.root]
    const nodes: TopologyNode[] = []
    const edges: TopologyEdge[] = []
    const unresolved: UnresolvedDependency[] = []
    const fiberIds = new Map<Fiber, string>()

    // Plugin nodes. The root fiber is not registered, so synthesize it to root
    // the fiber tree; its uid is 0 by construction.
    nodes.push({ id: 'p:0', kind: 'plugin', label: 'root', state: 'ACTIVE', parent: null, inject: [] })
    for (const runtime of root.registry.values()) {
      for (const fiber of runtime.fibers) {
        const uid = fiber.uid
        if (uid === null) continue
        const id = `p:${uid}`
        fiberIds.set(fiber, id)
        const parentUid = fiber.parent.fiber.uid
        // Loader-mounted fibers carry the module specifier they were imported
        // from (the npm/package path); programmatic mounts do not.
        const source = (fiber as unknown as { entry?: { options?: { name?: string } } }).entry?.options?.name
        nodes.push({
          id,
          kind: 'plugin',
          label: fiber.name,
          state: fiberStateName(fiber.state as number),
          parent: parentUid === null ? null : `p:${parentUid}`,
          inject: Object.keys(fiber.inject),
          ...(source === undefined ? {} : { source }),
        })
      }
    }

    // Service nodes and provides edges. Store keys are isolation labels.
    const implIds = new Map<object, string>()
    const scopeIds = new Map<symbol, string>()
    let isolateCounter = 0
    for (const key of Object.getOwnPropertySymbols(root.reflect.store)) {
      const impl = root.reflect.store[key]
      if (impl === undefined) continue
      let scope = scopeIds.get(key)
      if (scope === undefined) {
        scope = key === root[Context.isolate][impl.name] ? 'root' : `isolate-${isolateCounter++}`
        scopeIds.set(key, scope)
      }
      const serviceId = `s:${scope}:${impl.name}`
      implIds.set(impl, serviceId)
      nodes.push({ id: serviceId, kind: 'service', label: impl.name, scope })
      const providerId = fiberIds.get(impl.ctx.fiber)
      if (providerId !== undefined) {
        edges.push({ source: providerId, target: serviceId, kind: 'provides', service: impl.name })
      }
    }

    // A waiting fiber is only idle when the same plugin already runs somewhere
    // else. Optional-service followers (`ctx.inject(['execHosts'], …)` in DSH's
    // tools) mount one such child per scope and stay PENDING until their scope
    // needs the service; a plugin with no ACTIVE instance is genuinely stopped.
    // Identity is the owning plugin, not the display name (two distinct
    // plugins may share one): the nearest Loader entry's module name, else the
    // nearest named Cordis runtime. Anonymous follower callbacks
    // (`ctx.inject(deps, fn)`) have neither, so they inherit the nearest
    // ancestor's identity — the plugin whose optional service they follow.
    const entryName = (fiber: Fiber): string | undefined =>
      (fiber as unknown as { entry?: { options?: { name?: string } } }).entry?.options?.name
    const ownerIdentity = (fiber: Fiber): object | string => {
      // The walk must terminate: a fiber's parent chain ends at the root fiber,
      // whose parent context points back at itself. Without the visited set an
      // unnamed fiber spins forever here and blocks the host event loop.
      const seen = new Set<Fiber>()
      let current: Fiber | null = fiber
      while (current !== null && !seen.has(current)) {
        seen.add(current)
        // A Loader entry names the module that owns this fiber; its anonymous
        // followers inherit that module identity.
        const name = entryName(current)
        if (name !== undefined && name !== '') return `entry:${name}`
        if (current.runtime !== null && current.runtime.name !== undefined && current.runtime.name !== '') {
          return current.runtime
        }
        current = current.parent.fiber ?? null
      }
      return fiber.runtime ?? fiber
    }
    const activeOwners = new Set<object | string>()
    for (const fiber of fiberIds.keys()) {
      if (fiberStateName(fiber.state as number) === 'ACTIVE') activeOwners.add(ownerIdentity(fiber))
    }

    // Inject edges, or unresolved declarations for dependencies with no active provider.
    for (const [fiber, id] of fiberIds) {
      const state = fiberStateName(fiber.state as number)
      // A disposed or unloading fiber is gone; its lingering inject map is not a signal.
      if (state === 'DISPOSED' || state === 'UNLOADING') continue
      const waiting = state === 'PENDING' || state === 'LOADING'
      for (const name of Object.keys(fiber.inject)) {
        const impl = fiber.committed?.[name]
        if (impl === undefined) {
          const kind = waiting
            ? activeOwners.has(ownerIdentity(fiber)) ? 'idle' : 'waiting'
            : 'missing'
          unresolved.push({ plugin: id, service: name, state, kind })
          continue
        }
        const serviceId = implIds.get(impl)
        if (serviceId !== undefined) {
          edges.push({ source: serviceId, target: id, kind: 'injects', service: name })
        }
      }
    }

    return {
      kind: 'bipartite',
      generatedAt: new Date().toISOString(),
      nodes,
      edges,
      unresolved,
    }
  }

  /**
   * Capture the runtime topology and derive its graph-theory analysis.
   * @returns the bipartite snapshot, its collapsed projection, and metrics.
   */
  @Remote('analyze')
  analyze(): TopologyAnalysis {
    return analyzeGraph(this.snapshot())
  }

  /**
   * Export the current topology in one serialized format.
   * @param format - `json` (node-link document), `dot` (Graphviz source), or `svg` (Graphviz-rendered SVG).
   * @param rankdir - Graphviz layout direction for `dot`/`svg`; ignored by `json`.
   * @returns the serialized document for the format.
   */
  @Remote('render')
  async render(format: RenderFormat, rankdir: Rankdir, theme?: 'light' | 'dark'): Promise<string> {
    const palette: DotPalette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
    const analysis = this.analyze()
    if (format === 'json') return renderJson(analysis)
    if (format === 'dot') return renderCompleteDot(analysis, rankdir, palette)
    const graphviz = await (this.graphvizPromise ??= Graphviz.load())
    const mainSvg = graphviz.dot(renderDot(analysis, rankdir, palette), 'svg')
    if (isolatedNodes(analysis).length === 0) return mainSvg
    const isolatedSvg = graphviz.dot(renderIsolatedDot(analysis, rankdir, palette), 'svg')
    return composeGraphvizSvgs(mainSvg, isolatedSvg, rankdir, palette.canvas)
  }
}

export default PluginTopologyService
