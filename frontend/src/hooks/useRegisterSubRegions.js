import { useRef, useState } from 'react';
import { markPostcodePromptDismissed } from '../api/settingsApi.js';
import { getSubRegions } from '../api/subRegionApi.js';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { pickerApplies, SAVE_FAILED } from '../utils/subRegionCopy.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { STEPS } from '../utils/registerSteps.js';

/** How long registration waits for the sub-region read before carrying on to the Welcome without the step. */
const SUB_REGION_READ_MS = 4000;

/** The sub-region state, or null when the read fails or is slower than {@code ms}. Never rejects. */
function readSubRegionsWithin(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    getSubRegions().then(
      (answer) => { clearTimeout(timer); resolve(answer); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

/**
 * What follows the postcode step: whether there are sub-regions to choose, the choice, and the save. It
 * lives in the page, not in the step, so that the reader's choices survive Back.
 *
 * @param {object} page the page's raw setter {@code setStep}, and {@code suppressPostcodePrompt} from the
 *   auth context
 * @returns {object} the handlers {@code HomeStep} is given and what {@code SubRegionsStep} draws
 */
export default function useRegisterSubRegions({ setStep, suppressPostcodePrompt }) {
  // The SUB_REGIONS step: the GET's answer, the ids chosen so far (client state; nothing is saved until
  // Continue), and whether the reader has edited them, which stops a returning Back from re-suggesting.
  const [state, setState] = useState(null);
  const [selected, setSelected] = useState([]);
  const editedRef = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // After HOME (saved or skipped): ask the server whether there is anything to choose. Skipped silently
  // when enforcement is off, the account is Pro or Admin, or the read fails: a reader is never held at
  // registration for a step that cannot be shown. The pre-selection is the server's suggestion (nearest
  // to home) and is recalculated on a return from Back unless the reader has already edited it.
  async function continueAfterHome() {
    // The caller (PostcodeCapture) awaits this, so HOME's buttons stay held for the read; a read that
    // fails or takes longer than the timeout is "nothing to choose", never a reader stuck on HOME.
    const answer = await readSubRegionsWithin(SUB_REGION_READ_MS);
    if (!pickerApplies(answer)) {
      setStep(STEPS.SUCCESS);
      return;
    }
    setState(answer);
    if (!editedRef.current) {
      setSelected(answer.picks.length > 0 ? answer.picks.map((p) => p.areaId) : answer.suggested);
    }
    setError('');
    setStep(STEPS.SUB_REGIONS);
  }

  // "Skip for now" IS the reader's dismissal of the postcode prompt. Suppressed first, in memory, so
  // a PUT that fails cannot bring the prompt overlay back over the Welcome or the app this session
  // (the server flag stays due and the next page load asks again — the safe direction); then the
  // dismissal is recorded, a failure ignored, and the Welcome shows.
  async function skipHome() {
    suppressPostcodePrompt();
    try {
      await markPostcodePromptDismissed();
    } catch {
      // The reader is signed in and skipping; nothing here is worth stopping them for.
    }
    await continueAfterHome();
  }

  function choose(ids) {
    editedRef.current = true;
    setSelected(ids);
  }

  async function save() {
    setError('');
    setBusy(true);
    try {
      await persistSubRegions(selected);
      setStep(STEPS.SUCCESS);
    } catch (err) {
      setError(apiErrorMessage(err, SAVE_FAILED));
    } finally {
      setBusy(false);
    }
  }

  return {
    state, selected, choose, error, busy, continueAfterHome, skipHome, save,
  };
}
