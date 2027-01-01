# Low-cloud blend switches on Model Config

**Status:** built 2027-01-01 (not yet released). Asked for by the owner the same day, revised after one read-only review. Replaces the two configuration keys of `low-cloud-blend-rescue-plan.md` §3 and `low-cloud-blend-all-days-plan.md` §3, none of which has been in a release (latest: v2.47.8).

## 1. What the owner gets

Operations → Runs → Model Config, admin only: one card, "Low cloud from four weather models", under the model cards on the two batch tabs. Real checkboxes that save at once, as the Emails one does (the owner asked for checkboxes, a dated exception to screen-spec C5).

| Tab | Checkbox | Stored setting when it is the lowest box ticked |
|---|---|---|
| Near-term (today, tomorrow) | Record what it says, next to the figure we use now. Ratings do not change. | `RECORD` |
| | Give places ruled out for low cloud a second chance. Changes ratings. | `RESCUE` |
| Far-term (two, three days) | Record what it says, next to the figure we use now. Ratings do not change. | `RECORD` |
| | Use it two days ahead, wherever it is available. Changes ratings. | `TWO_DAYS` |
| | Use it three days ahead as well. Changes ratings. | `TWO_AND_THREE_DAYS` |

A ladder: ticking a box ticks those above it; unticking one unticks those below it. Unticking Record means `OFF`. One press saves one setting. The boxes are drawn from what the server holds, never from a press that failed.

Under the boxes:
- Near-term: "Starts with the next forecast run."
- Far-term: "Starts with the next overnight run. Settled areas may keep their current rating for up to a day and a half."
- Both tabs, for **both** halves (UK time): "Today and tomorrow: last changed 4 Jan 2027, 09:12" / "Two and three days ahead: never changed". Both are shown so the owner can see when each half went on.
- Once any setting has changed ratings: "First switched on to change ratings: 4 Jan 2027, 09:12" (it says when the box was ticked, not that a run has happened yet).

## 2. Storage

Table `low_cloud_blend_change`: `id`, `scope VARCHAR(10)` (`NEAR`/`FURTHER`), `setting VARCHAR(30)` (never `value`: a reserved word in H2), `changed_at TIMESTAMPTZ` (`Instant`), `changed_by VARCHAR(50)` (the username, as `sub_region_policy` does; nullable). **Append-only.** In force = the highest `id` of a scope; no row = `OFF`. No seed rows. Saving the setting already in force writes nothing.

The first switch-on, for `drift.py --cutoff`, is the earliest `changed_at` whose setting is `RESCUE`, `TWO_DAYS` or `TWO_AND_THREE_DAYS`, in UTC:
`SELECT to_char(date_trunc('second', min(changed_at AT TIME ZONE 'UTC')), 'YYYY-MM-DD"T"HH24:MI:SS') FROM low_cloud_blend_change WHERE setting IN ('RESCUE','TWO_DAYS','TWO_AND_THREE_DAYS');`

## 3. Backend

- `LowCloudBlendProperties` is deleted. Its questions move to an immutable `LowCloudBlendSettings` (near, further).
- `LowCloudBlendSettingsService` answers `current()`: an in-memory snapshot loaded on first use and dropped on a write and when that transaction ends, as `SubRegionPolicyService` does. It **never throws**: a failed read is logged and not cached, and answers the last settings known good (a read that succeeded, updated by each committed save; `OFF` only when there has never been one). It is read once when the application is ready. It depends only on its repository, the clock and the transaction manager, never on a batch class (that would be a circular dependency and the app would not start).
- Every consumer holds the service and calls `current()` **at the moment of use**. `OpenMeteoService` passes the source, not a settings value, to `OpenMeteoPrefetcher`; otherwise the setting would freeze at startup. One snapshot per `LowCloudBlendStep.apply` and one per `RescueRetryPrefetch.prepare`.
- A separate switch service, used only by the controller, refuses while `isForecastSubmissionRunning()` with the existing `RunInProgressException` (409 with its sentence), then saves. That guard covers the nightly, intraday, evening and admin region runs. Force-submit never uses the blend. Not `PaidWork`: it can hold for 24 hours and would block switching off.
- The retry runs outside the guard. Switching everything off between a run and its retry can stand down a rescued slot whose request failed, as setting `off` and restarting did. The same goes for going from `RESCUE` to `RECORD` while the further setting swaps nothing. Accepted.
- `GET` and `PUT /api/models/low-cloud-blend`, ADMIN. GET: per scope the setting and last change, and the first rating-changing time. PUT `{scope, setting}`: an unknown or wrong-scope setting → 400. `GET /api/models` is not touched: its payload is replaced wholesale by the screen after model saves and carries the cost figures.
- The configuration keys and environment variables go completely.

## 4. Frontend

The hook lives in `ModelSelectionView`, so changing tab keeps its state. While a save is out the boxes are `aria-disabled` (focus is kept) and a press is ignored. A failed save is a `role="alert"` line, by the boxes on a batch tab and at the top of every other tab (Model Config opens on Aurora), and it names its half ("today and tomorrow" or "two and three days ahead"); the setting is read again, and the status line says "Checking the current setting…" meanwhile. A timeout says the change may have been made (`noAnswer()`); a 409 shows the server's sentence. A save that lands is said as "Saved" until the next press or the screen is left. A failed first load is said on the card only. A save can outlive the screen: a small store beside `utils/modelSaves.js` (not that module, which is keyed by run type) holds the save in flight and any failure not yet told; on mount, wait for it and read again; cleared at sign-out beside `forgetModelSaves`. 44 px targets on a phone.

## 5. Docs and tests

- `application-example.yml`, `reference/configuration.md`, `pipeline.md`, `database-migrations.md`, `api-endpoints.md`, `platform.md`, `screen-spec.md` C5, both blend plans, `scripts/far-cloud-p1/README.md` (where the switch-on time comes from), and the four unreleased `20270101-low-cloud-blend-*.md` changelog entries, which name keys that will never ship.
- **Never edit V258 to V261**, comments included: it changes their checksums.
- A Testcontainers test for the migration; a test that a change takes effect without a restart; a context test that the app starts.

## 6. Not included

No confirmation dialog: switching the model, which changes every rating, has none. No gap between the two switch-ons is needed (all-days plan §10). All-days plan §7a (`FULL`) would be one more near-term box.
