import ProTag from '../auth/ProTag.jsx';
import GuideLink from '../guide/GuideLink.jsx';

/** What a Pro reader's section holds: the heading and one line, with nothing to choose. */
export default function SubRegionProLine() {
  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="text-xs font-semibold text-ink-3 ">Your sub-regions</h3>
        <GuideLink section="subRegions" label="About sub-regions" />
      </div>
      <p className="flex items-baseline gap-2 text-sm text-ink-2" data-testid="sub-regions-pro-line">
        <ProTag />
        <span>Pro covers every sub-region.</span>
      </p>
    </>
  );
}
