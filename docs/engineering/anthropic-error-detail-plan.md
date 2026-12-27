# Anthropic error detail: `apiMessage()`, `errorCode()` and `requestId()`

Status: plan, 2026-12-04, revised after two adversarial reviews (findings folded in below). Two phases, one PR each.
Phase 1 is backend only with no migration. Phase 2 adds a column and one line of admin UI, and is the owner's call.

## Why

An audit of the Anthropic Java SDK releases from 2.72 to 3.17 (we are on 3.11) found one change worth using.
SDK 3.5 added structured accessors to `AnthropicServiceException`. All are `public final`, return `Optional`, and
exist in 3.11 (checked with `javap`):

| Accessor | Reads |
|---|---|
| `apiMessage()` | `body.error.message` |
| `errorCode()` | `body.error.details.error_code` (empty, never a throw, when absent or unparseable) |
| `requestId()` | the first `request-id` response header |
| `type()` / `errorType()` | `body.error.type` as `com.anthropic.models.ErrorType` |

We use none of them. Three consequences:

1. **The content-filter test matches free text in `getMessage()`.** `ClaudeRetryPredicate.isContentFilter` checks for
   a 400 whose `getMessage()` contains `"content filtering"`, and `MetricsLoggingDecorator.handleFailure` repeats the
   test inline. In 3.11 `getMessage()` is `"<status>: " + the whole JSON body`. SDK 3.17 changes it to the API's
   error message plus the request path. There is **no error code** for this rejection (none of the SDK's
   `ErrorDetails` variants relate to filtering), so a text match has to stay. It should read `apiMessage()`, which
   no SDK version reformats, and fall back to `getMessage()`: no fixture in the repo proves the phrase sits in
   `error.message` (every content-filter test mocks `getMessage()` as `"Output blocked by content filtering
   policy"`), so the fallback is what keeps detection safe.
2. **A failed call's `error_type` says only `anthropic_<status>`.** A 400 or 403 with an error code
   (`contract_spend_limit_reached`, `enforced_spend_limit_reached`, `organization_on_hold`, `ramp_limit_exceeded`, …)
   is logged as a bare `anthropic_400`, so an admin reading Job Runs cannot tell a spend limit from a bad request.
   Two writers set no `error_type` at all: Ask's turn rows and the briefing gloss rows.
3. **The request ID is not kept on purpose.** In 3.11 it is usually present by accident, inside the serialised body
   in `error_message`, but that row is clipped to 500 characters. From 3.17, `getMessage()` drops the body, so the ID
   disappears altogether.

## Phase 1: classification (no migration, no UI)

### 1a. Content filter reads `apiMessage()`

`ClaudeRetryPredicate.isContentFilter(ex)` becomes: status 400 **and** (`ex.apiMessage()` contains
`"content filtering"`, **or** `ex.getMessage()` contains it). Both are checked, not "fallback only when empty", so a
body whose `error.message` words it differently but whose serialised body still carries the phrase keeps matching
on 3.11.

`MetricsLoggingDecorator.handleFailure` drops its inline copy and calls `ClaudeRetryPredicate.isContentFilter`.

### 1b. `error_type` carries the error code

`EvaluationFailure.errorTypeOf` returns, for an `AnthropicServiceException` that is not the content filter:

- `anthropic_<status>` when `errorCode()` is empty (unchanged), or
- `anthropic_<status>_<code>` when it is present, e.g. `anthropic_400_contract_spend_limit_reached`.

The code is lowercased, and anything outside `[a-z0-9_]` becomes `_`. The longest SDK code makes a 52-character
value; `JobRunService` already clips `error_type` to 100 (`ERROR_TYPE_MAX_CHARS`), so no new clip is needed.

Reviewed as safe: nothing in `src/main`, JPQL or the frontend compares or prefix-matches an `anthropic_…` value.
The frontend prints it as it is (`frontend/src/utils/jobRunPanel.js:38`), and the only `errorType` equality check is
`=== 'regex_fallback'`. The only JPQL that reads `errorType` (`ApiCallLogRepository`'s `BatchCallOutcome`
projection) serves batch rows, which never pass through `errorTypeOf`.

### 1c. The two writers that set no `error_type`

- **Ask turns.** `ClaudeAskEngine` (the `catch (Exception e)` around `callModel`, about line 399) passes only the
  status to `logTurn`, and `AskJobRunService.writeRow` calls the `logApiCall` overload that takes no error type.
  Carry `EvaluationFailure.errorTypeOf(e)` through `logTurn` / `Turn` to a `logApiCall` overload that takes
  `errorType`; add that overload to `JobRunService` (the 13-argument one gains an `errorType` parameter, and the
  existing overloads delegate with `null`).
- **Briefing gloss.** `BriefingGlossService` (about line 336) logs a failed gloss with a null status and no error type.
  Pass `EvaluationFailure.httpStatusOf(e)` and `errorTypeOf(e)`.

### 1d. Wording

`ClaudeBreakerIgnorePredicate`'s Javadoc and `jobRunPanel.js:26` say `anthropic_401` / `anthropic_403`. Add that the
value may carry a `_<code>` suffix.

### Phase 1 tests (`docs/engineering/test-improvement-standards.md`; pin every stub argument)

Build real exceptions with the SDK's builders, not mocks, so the accessors read a real body and header:
`BadRequestException.builder().headers(Headers.builder().put("request-id", "req_test").build())
.body(JsonValue.from(Map.of("type", "error", "error", Map.of(...)))).build()`.

- `ClaudeRetryPredicateTest`: detected from `apiMessage()`; detected from `getMessage()` alone (existing mocks, kept);
  a 400 without the phrase is not; a 500 carrying the phrase is not.
- `EvaluationFailureTest`: no code → `anthropic_400`; with code → `anthropic_400_<code>`; a code with odd characters
  is sanitised; content filter wins over a code.
- `MetricsLoggingDecoratorTest`: the content-filter warning still fires through the shared check; the row's
  `error_type` carries the code.
- Ask engine and `AskJobRunService` tests: a failed turn's row carries `error_type`.
- `BriefingGlossService` test: a failed gloss row carries the status and `error_type`.

## Phase 2: request ID column (owner's call: it needs a migration)

### Why a column, not text in `error_message`

The first draft appended ` [request_id=…]` to `error_message`. Review showed two problems:

- `JobRunService` clips `error_message` to 500 characters from the end (`truncate`, lines 246, 464, 575), so a
  suffix is lost on any long 3.11 body. It is worse for Ask: its message gets the class name in front and has no
  `response_body` copy.
- Job Runs groups errors by `SUBSTRING(error_message, 1, 120)` (`ApiCallLogRepository.groupErrorsByJobRuns`,
  read by `RunsCallsService`). A prefix, or 3.17's shorter messages, would put the unique ID inside that key, and
  every failure would become its own group.

So the ID gets its own column and stays out of `error_message`, which also leaves `response_body` (the raw body)
untouched.

### Changes

- Migration `V233__api_call_log_request_id.sql` (check the tree for the latest number first):
  `ALTER TABLE api_call_log ADD COLUMN request_id VARCHAR(100);` nullable, no backfill. Testcontainers test per
  `dev-and-testing.md`.
- `ApiCallLogEntity.requestId`; `ApiCallLogDto.requestId`.
- New helper `EvaluationFailure.requestIdOf(Throwable)` → the ID for an `AnthropicServiceException`, else `null`.
- The writers from phase 1 (sync decorator, aurora via `ClaudeSyncOutcome`, Ask, briefing gloss) pass it. Add it as a
  parameter to the terminal `logAnthropicApiCall` and `logApiCall` overloads; existing overloads delegate with
  `null`. `ClaudeSyncOutcome` gains a `requestId` component, filled by `failure(Exception, …)`.
- `MetricsLoggingDecorator.handleFailure`'s `LOG.error` line names the request ID.
- Admin UI: `FailedCalls` in `frontend/src/components/runs/JobRunSections.jsx` shows `Request <id>` under the message
  when present, in monospace, `data-testid="failed-call-request-id"`. Admin-only already (`JobMetricsController` is
  `hasRole('ADMIN')`). Frontend test for present and absent.
- **Sky Eval.** `SkyRatingEvalService` stores `e.getMessage()` in `sky_rating_eval_run.error_message` (TEXT, not
  clipped, no grouping) and no call-log row exists for those calls. Append ` (request <id>)` there when present.

### Phase 2 tests

Migration test; `JobRunServiceTest` (column written, `null` when absent); each writer passes the ID; `ApiCallLogDto`
mapping; Sky Eval failure message; the frontend `FailedCalls` cases.

## Checked and safe (from the reviews)

- **Nothing new reaches a non-admin.** `api_call_log` reaches the browser only through admin-gated
  `JobMetricsController` endpoints. `ClaudeSyncOutcome`'s message goes to the call log and an aurora log line, never
  the aurora state or banner. Ask's failure reason (`AskRun.reason`) is never shown to a reader: `AskService` logs it
  and returns the fixed `ENGINE_FAILED`; only the admin dry-run returns it. No ETag-shared payload carries any of it.
- **Retry rules** (`ClaudeRetryPredicate`, `AskRetryPredicate`, `BatchSubmitRetryPredicate`) key on status numbers,
  which SDK 3.5's new exception subclasses did not change.
- **Existing mock-based tests.** Mockito's inline mock maker returns `Optional.empty()` from the final accessors, so
  they keep passing through the `getMessage()` path.

## Out of scope

- **Spend-limit and billing errors changing run behaviour** (breaker ignores them, the run stops). A spend-limit 403
  is already ignored by the breaker as a key rejection, and a 400 is not retried and trips the breaker within a few
  calls, so the run stops as `circuit_open`. Deciding more is the owner's call once 1b has made one visible.
- **The batch path.** Per-request batch failures arrive as result objects, not exceptions, and the submission path
  only writes log lines.
- **Log-only gloss sites** (`AuroraGlossService`, `BluebellGlossService`, the briefing gloss's other catch). No row.
- **Request IDs on successful calls.** That needs the SDK's raw-response wrapper at every call site.

## Gates and delivery

Per CLAUDE.md: a Sonnet subagent builds each phase in its own worktree. It runs the backend ladder through
`clean verify` (excluding `**/integration/**`), the Checkstyle metrics budget, and the changed-lines check, plus, for
phase 2, the frontend's five commands. Changelog entries: `changelog.d/20261204-anthropic-error-code.md` (phase 1)
and `changelog.d/<date>-anthropic-request-id.md` (phase 2). If `docs/engineering/reference/pipeline.md` lists
`error_type` values, update it in phase 1. Neither phase touches the sky prompt, its user message or the output
schema, so no Sky Eval gate.
