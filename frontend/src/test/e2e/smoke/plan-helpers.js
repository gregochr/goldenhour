/**
 * The plan server answered by a spec and held in memory (nothing is written to the backend), shared by the specs that
 * need a saved plan on screen.
 */

export const PLACE = 'Coniston Old Man';
export const SECOND = 'Bamburgh Beach';
const NAMES = [PLACE, SECOND];

/**
 * The plan server, held in memory: PUT and DELETE change it, and the update answers for whatever it holds. {@code history}
 * gives each place's forecast points by name, as {@code [hoursAgo, stars]} pairs oldest first, {@code null} stars for a
 * stood-down one.
 */
export async function servePlans(page, { plans = [], opened = false, history = {} } = {}) {
  const calls = [];
  const names = new Map();
  await page.route('**/api/user/plans**', async (route) => {
    const request = route.request();
    const parts = new URL(request.url()).pathname.split('/').slice(4);
    calls.push(`${request.method()} ${parts.join('/')}`);
    const [date, type, leaf, id] = parts;
    if (leaf === 'places') {
      let plan = plans.find((p) => p.date === date && p.type === type);
      if (!plan) {
        plan = {
          date, type, locationIds: [], openedAt: null, outcomeDoneAt: null,
        };
        plans.push(plan);
      }
      plan.locationIds = plan.locationIds.filter((each) => each !== Number(id));
      if (request.method() === 'PUT') {
        plan.locationIds.push(Number(id));
        // The specs add in NAMES' order, so an id's name is the one at its first arrival.
        if (!names.has(Number(id))) names.set(Number(id), NAMES[names.size]);
      }
      if (plan.locationIds.length === 0) plans.splice(plans.indexOf(plan), 1);
      return route.fulfill({ json: { plans } });
    }
    if (leaf === 'update') {
      const plan = plans.find((p) => p.date === date && p.type === type);
      const now = await page.evaluate(() => new Date().toISOString());
      const places = (plan?.locationIds ?? []).map((each) => [each, names.get(each) ?? PLACE]);
      return route.fulfill({ json: update(date, type, places, now, { opened, history }) });
    }
    if (leaf === 'opened' || leaf === 'outcome-done') {
      const plan = plans.find((p) => p.date === date && p.type === type);
      if (plan) plan[leaf === 'opened' ? 'openedAt' : 'outcomeDoneAt'] = new Date().toISOString();
    }
    return route.fulfill({ json: { plans } });
  });
  return { plans, calls };
}

/** The first place is the best, rated 4; the others stand at 3. */
function update(date, type, places, now, { opened, history }) {
  const pointsOf = (name) => (history[name] ?? []).map(([hoursAgo, stars]) => ({
    at: new Date(Date.parse(now) - hoursAgo * 3_600_000).toISOString(),
    state: stars == null ? 'STOOD_DOWN' : 'RATED',
    stars,
    tooChangeable: false,
  }));
  const best = places.slice(0, 1).map(([locationId]) => locationId);
  return {
    date,
    type,
    baselineAt: now,
    baselinePassed: opened,
    latestForecastAt: now,
    places: places.map(([locationId, name], i) => {
      const stars = i === 0 ? 4 : 3;
      return {
        locationId,
        name,
        state: 'RATED',
        stars,
        tooChangeable: false,
        before: opened ? { state: 'RATED', stars } : null,
        reason: null,
        latestAt: now,
        fresh: opened,
        history: { points: pointsOf(name) },
      };
    }),
    best,
    bestBefore: opened ? best : [],
  };
}
