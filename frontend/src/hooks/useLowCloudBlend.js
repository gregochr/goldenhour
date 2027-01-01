import { useEffect, useRef, useState } from 'react';
import { getLowCloudBlend } from '../api/lowCloudBlendApi.js';
import {
  lowCloudBlendFailureSaid, lowCloudBlendSaveOut, sendLowCloudBlendSave, takeLowCloudBlendFailure,
} from '../utils/lowCloudBlendSaves.js';

const LOAD_FAILED = 'The low-cloud settings could not be loaded';

/** Reads the settings and draws them unless the screen has gone; says whether the server answered. */
async function readInto(gone, setServed) {
  try {
    const data = await getLowCloudBlend();
    if (!gone()) setServed(data);
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

/**
 * A visit's first read, which also says a refusal nobody has heard and waits out a save an earlier visit left.
 * Nothing is drawn, said or marked as said once the screen has gone.
 */
async function firstRead({
  gone, setServed, setError, setUnread, setSaved, setChecking, release,
}) {
  const earlier = lowCloudBlendSaveOut();
  const loaded = await readInto(gone, setServed);
  if (gone()) return;
  // A save refused while no screen was there to say so.
  const missed = takeLowCloudBlendFailure();
  if (missed) setError(missed);
  setUnread(!loaded);
  if (earlier) {
    try {
      const data = await earlier.save;
      if (!gone()) {
        setServed(data);
        setError(null);
        setSaved(earlier.scope);
      }
    } catch (err) {
      console.error(err);
      if (gone()) return;
      lowCloudBlendFailureSaid(earlier);
      setError(earlier.failure);
      // The read above may have been answered from before the change landed.
      setChecking(true);
      await readInto(gone, setServed);
      if (!gone()) setChecking(false);
    }
    if (gone()) return;
  }
  release();
}

/**
 * The settings as the server holds them, and the save of one of them. What is shown is only ever what the server
 * answered, never what was pressed. While a save is out, including one an earlier visit left, and while it is read
 * back after a failure, {@code saving} is true and presses are ignored.
 *
 * @returns {{served: (object|null), saving: boolean, checking: boolean, saved: (string|null), error: (string|null),
 *   loadError: (string|null), save: function(string, string): Promise<void>}} {@code error} is a save that failed,
 *   said on every tab; {@code loadError} is the card's alone; {@code saved} is the scope last saved.
 */
export default function useLowCloudBlend() {
  const [served, setServed] = useState(null);
  const [error, setError] = useState(null);
  const [unread, setUnread] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(() => lowCloudBlendSaveOut() !== null);
  // Set at once, so a second press in the same instant as the first is refused too.
  const busy = useRef(lowCloudBlendSaveOut() !== null);
  const goneRef = useRef(false);

  useEffect(() => {
    let left = false;
    goneRef.current = false;
    // Released here too when the save answered between the first draw and this effect.
    const release = () => {
      busy.current = false;
      setSaving(false);
    };
    void firstRead({
      gone: () => left, setServed, setError, setUnread, setSaved, setChecking, release,
    });
    return () => {
      left = true;
      goneRef.current = true;
    };
  }, []);

  const save = async (scope, setting) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    setSaved(null);
    const entry = sendLowCloudBlendSave(scope, setting);
    try {
      const data = await entry.save;
      setServed(data);
      setSaved(scope);
    } catch (err) {
      console.error(err);
      // A screen that has been left keeps the refusal for the next one to say.
      if (goneRef.current) return;
      lowCloudBlendFailureSaid(entry);
      setError(entry.failure);
      // The server may hold the change all the same, so it is read again before another press is taken.
      setChecking(true);
      await readInto(() => goneRef.current, setServed);
      setChecking(false);
    }
    busy.current = false;
    setSaving(false);
  };

  return {
    served, saving, checking, saved, error, loadError: unread && !served ? LOAD_FAILED : null, save,
  };
}
