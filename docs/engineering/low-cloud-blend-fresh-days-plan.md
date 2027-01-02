# The low-cloud blend on fresh days: the marks, fixed in advance

**Status:** marks fixed 2026-12-31, before any fresh day exists. Nothing to build in the app. Score on or after 30 January 2027.
Follows `low-cloud-blend-at-our-places-plan.md` §10 and §11, and replaces its hidden run as the fresh-days proof (§6 below).

## 1. The question

The blend made about 17 to 19% fewer wrong low-cloud calls, but every result so far shares the same October to December days. Near our own places, letting slots back in
looked right about four times in five, and ruling new ones out little better than a coin toss. That split was noticed after the result, so it proves nothing yet.

Two uses are tested, in this order:

- **Rescue only:** a slot is stood down only if **both** today's number and the blend are over 60. The blend can let a slot back in, never rule one out.
- **Everything:** the blend decides alone.

A **slot** here is one airport, date, event **and look**, as in Part A's counts.

## 2. What is fixed

- **Days:** events dated **1 to 28 January 2027**. No day before is used, and none is dropped except under §4.
- **Method:** exactly Part A (`cone_extract.py`, `cone_observe.py`, `cone_score.py`): the same 55 airports (`data/stations.csv`, sha256
  `e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469`, not re-chosen; one with no 2027 file counts as no reports), made-up viewpoints, looks, run choice, four models
  and truth. "Now" is the replayed Met Office cone over 60.
- **The translation table is frozen:** `scripts/low-cloud-blend/data-cone/choice.json` as merged in #2817, sha256
  `e4be93a9b20f828c273b6514a8d94b89ea397acfd4a2078aa42783c4ab8d8ba2`. No refit, no new line.
- **Bounds:** one-sided 95%, days resampled in blocks of 5, 2,000 draws, seed 20261230.
- The scorer is written and tested on old days, and merged, **before** any January airport report is downloaded. The January days are scored once.

## 3. The marks

**Rescue only passes** if all hold:

1. it makes at least **5% fewer** wrong calls than now, lower bound above zero;
2. at least **60%** of the slots it lets back in were truly clear of low cloud, lower bound above 50%;
3. counted separately, at least 50% were truly clear at sunrise, at sunset, in the north of England, and in every other region with 30 or more (no bounds:
   too few).

**Ruling slots out passes** only if rescue only has passed, and:

4. at least **60%** of the slots it newly stands down were truly blocked, lower bound above 50%;
5. counted separately, at least 50% were truly blocked at sunrise, at sunset, and in the north of England.

Fewer than 30 at sunrise, at sunset or in the north means that mark is **not** met. Marks 1 and 2 overlap: there are fewer wrong calls exactly when more than half the
rescues are right. Both stay, because one sizes the gain and the other its reliability.

**What each result leads to:**

| Rescue only | Ruling out | Next |
|---|---|---|
| pass | pass | plan to use the blend for everything |
| pass | not | plan to use it only to let slots back in |
| not | either | stop; the app stays as it is |

Why 60% and not simply better than half: a wrong stand-down hides a good morning, and a wrong rescue spends a rating and may send someone out for nothing. A change that is right only just more
often than wrong is not worth either.

**For comparison,** the days already scored gave: rescue only 10.3% fewer, 68% right (66% in the north); ruling out 63% right (61% in the north, 58% at sunrise). By resampling those days, 28 days would pass a rescue as good as
that about 96% of the time and a ruling-out as good about 68%. January may differ, so the true chances are lower. **A "not" for ruling out may therefore just mean unproven.**

## 4. Not enough data

Needs 24 scored days, 50 airports, and 200 slots flipped each way. If any is missed, the days become 1 January to 11 February, scored whole and
once. Only counts are looked at to decide this. Still short then: "not enough data", and the app stays as it is.

**Airport reports are downloaded once** (once more only if extended), on the first day from 30 January that the 2027 files hold reports for 28 January at 50 airports (from 13 February, for
11 February, if extended). If that has not happened by 15 March, the answer is "not enough data". There is no second attempt under these marks: another test needs new
days and its own plan.

## 5. Shown beside it, deciding nothing

By look, event and look together, and region; without fog; with the thin-strip exemption; and at our own places if the owner runs one more export. New "How was it?" ratings are listed privately, not committed.

## 6. Why not a hidden run in the app

The replay matched 95% of production's stored values within 20 points, so the public archive answers the question with no app change and no Open-Meteo calls. Two things
it cannot show: the real number of calls, and that all four models arrive in time in one live request. If a use passes, its build starts hidden for a few days to check both,
before anyone sees a difference. The app also exempts thin strips, which these marks leave out, so that build plan must report
the result with the exemption.

## 7. Steps

| Step | What | When |
|---|---|---|
| F1 | Scorer for §3 in new files and folders (`data-fresh/`), tested on old days, merged. Today's scripts fix 2026 files, an end date of 27 December and a cached run list, so they cannot run January as they are | before 28 January |
| F2 | Collect January's forecasts and airport reports; report counts only | 30 January |
| F3 | Score once, write the result here | 30 January |

The forecast archive keeps about three months, so January is safe until April. Airport reports come from a new 2027 file per station, which does not exist yet;
if it is late, §4 says how long to wait. January says nothing about spring or summer.

## 8. Review record (2026-12-31)

One read-only reviewer, before any fresh day. Changed: slots defined per look; the sunrise, sunset and region marks added; what happens with too few flips or too little data; one
download and no second attempt; airports and table pinned by hash; the scripts' 2026 limits listed. The quoted figures and the chances of passing were recomputed and agree.
