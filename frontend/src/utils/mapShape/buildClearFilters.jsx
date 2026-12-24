import { buildScopeCounts } from '../mapScopeCounts.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function buildClearFilters({ fieldOut, props, scopeOut }) {
  const { activeStates, heatOffered, standGround } = fieldOut;
  const { heat } = props;
  const { heatArea } = scopeOut;
  const {
    scopeOwnCount, standFooterCount, countsSecondLine,
  } = buildScopeCounts({
    heatOffered, heatArea, heat, activeStates, standGround,
  });

  return { countsSecondLine, scopeOwnCount, standFooterCount };
}