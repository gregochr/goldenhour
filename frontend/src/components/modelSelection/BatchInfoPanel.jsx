/** How the scheduled batch runs choose what to send, shown on the two batch tabs. */
export default function BatchInfoPanel() {
  return (
    <div className="bg-surface border border-line rounded-lg p-4 text-sm text-ink-2 space-y-3" data-testid="batch-info-panel">
      <p className="font-medium text-ink">How scheduled batch runs work</p>
      <p>
        Scheduled runs send every location that passes weather triage and has no fresh evaluation to the
        Anthropic Batch API, in the nightly, intraday and evening cycles. Requests are split into two
        tiers with independent model selection:
      </p>
      <div>
        <p className="font-medium text-ink mb-1">Near-term vs far-term</p>
        <div className="space-y-2 tabular-nums text-xs mb-2">
          <div className="flex gap-4">
            <span className="text-on w-24 flex-shrink-0">Near-term</span>
            <span>T+0 and T+1, at every stability; skipped only by triage or a fresh evaluation.</span>
          </div>
          <div className="flex gap-4">
            <span className="text-on w-24 flex-shrink-0">Far-term</span>
            <span>
              Nightly cycle only: T+2 when settled or transitional, T+3 when settled, plus up to 6 GO
              headline contenders at T+2/T+3 that the stability gate would skip.
            </span>
          </div>
        </div>
      </div>
      <div>
        <p className="font-medium text-ink mb-2">Nightly cycle</p>
        <p className="mb-2">
          The weather stability classifier reads pressure tendency, precipitation probability, WMO weather
          codes and wind-gust variance for each grid cell. Based on this it assigns one of three stability
          levels:
        </p>
        <div className="space-y-2 tabular-nums text-xs">
          <div className="flex gap-4">
            <span className="text-on w-24 flex-shrink-0">Settled</span>
            <span>Clear high pressure pattern, low precipitation risk. T+0 to T+3.</span>
          </div>
          <div className="flex gap-4">
            <span className="text-on w-24 flex-shrink-0">Transitional</span>
            <span>Mixed signals — possible frontal approach or model uncertainty. T+0 to T+2.</span>
          </div>
          <div className="flex gap-4">
            <span className="text-on w-24 flex-shrink-0">Unsettled</span>
            <span>Active weather, falling pressure, or high precipitation variance. T+0 and T+1.</span>
          </div>
        </div>
        <p className="mt-2">
          The intraday cycle covers today&apos;s sunset and tomorrow&apos;s sunrise and sunset; the evening
          cycle covers tomorrow&apos;s sunrise and sunset.
        </p>
      </div>
      <div>
        <p className="font-medium text-ink mb-1">Why a run might produce no results</p>
        <p>
          If every sky location is stood down by triage and no woodland or bluebell site is due, the
          batch has zero requests and is not submitted.
        </p>
      </div>
    </div>
  );
}
