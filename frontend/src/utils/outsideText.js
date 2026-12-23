import { regionInSentence } from '../components/shared/ProUpsell.jsx';

/**
 * The sentence in the block above the rows of a place outside the reader's sub-regions (handoff task 5). With no
 * sub-region served the first clause names the place instead, and with no region the second says only the light.
 *
 * @param {{subRegionName: ?string, place: string, regionName: ?string}} facts
 * @returns {string}
 */
export function outsideText({ subRegionName, place, regionName }) {
  const why = subRegionName
    ? `${subRegionName} isn't one of your sub-regions, so ${place} has no ratings for you.`
    : `${place} isn't in one of your sub-regions, so it has no ratings for you.`;
  const still = regionName
    ? `Light times and the forecast for ${regionInSentence(regionName)} still show.`
    : 'Light times still show.';
  return `${why} ${still}`;
}
