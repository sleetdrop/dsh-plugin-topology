/**
 * Shared lifecycle-state ordering for every surface that ranks or folds
 * plugin states (table rows, inspector rail, findings). One map keeps the
 * "worst state wins" rule identical across the host and the browser.
 *
 * @module @sleetdrop/dsh-plugin-topology/state
 */

import type { PluginState } from './types.ts'

/** Worst-first lifecycle order; lower ranks are worse. */
export const STATE_SEVERITY: Record<PluginState, number> = {
  FAILED: 0,
  PENDING: 1,
  LOADING: 2,
  ACTIVE: 3,
  UNLOADING: 4,
  DISPOSED: 5,
}

/**
 * The worst lifecycle state in a group, so a broken instance is never hidden.
 * FAILED wins over PENDING; other states keep the first instance's state (a
 * merged node otherwise shows whatever the snapshot listed first).
 */
export function worstState(states: readonly PluginState[]): PluginState {
  if (states.includes('FAILED')) return 'FAILED'
  if (states.includes('PENDING')) return 'PENDING'
  return states[0] ?? 'ACTIVE'
}
