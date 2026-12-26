import RunsLiveStrip from './RunsLiveStrip.jsx';

/**
 * The running cycle's strip, or null while the server names no running cycle or it has not been read.
 *
 * @param {object} args
 * @param {number|null} args.liveId the cycle the live head names
 * @param {{detail: object|null}} args.live that cycle ({@code useCycleDetail})
 * @param {(id: number) => object|null} args.cycleRow its Day row, when on screen
 * @param {() => void} args.onOpen opens its panel
 * @returns {import('react').ReactElement|null}
 */
export default function runsLiveStripFor({ liveId, live, cycleRow, onOpen }) {
  if (liveId == null || live.detail?.run?.status !== 'RUNNING') return null;
  return <RunsLiveStrip detail={live.detail} item={cycleRow(liveId)} onOpen={onOpen} />;
}
