import { useEffect, useRef, useState } from 'react';
import { getLowCloudBlend } from '../api/lowCloudBlendApi.js';
import {
  lowCloudBlendFailureSaid, lowCloudBlendSaveOut, sendLowCloudBlendSave, takeLowCloudBlendFailure,
} from '../utils/lowCloudBlendSaves.js';

const LOAD_FAILED = 'The low-cloud settings could not be loaded';

/**
 * The settings as the server holds them, and the save of one of them. What is shown is only ever what the server
 * answered, never what was pressed. While a save is out, including one an earlier visit left, and while it is read
 * back after a failure, {@code saving} is true and presses are ignored.
 *
 * @returns {{served: (object|null), saving: boolean, error: (string|null),
 *   save: function(string, string): Promise<void>}}
 */
export default function useLowCloudBlend() {
  const [served, setServed] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(() => lowCloudBlendSaveOut() !== null);
  // Set at once, so a second press in the same instant as the first is refused too.
  const busy = useRef(lowCloudBlendSaveOut() !== null);
  const goneRef = useRef(false);

  useEffect(() => {
    let left = false;
    goneRef.current = false;
    async function read() {
      try {
        const data = await getLowCloudBlend();
        if (!left) setServed(data);
        return true;
      } catch (err) {
        console.error(err);
        return false;
      }
    }
    async function load() {
      const earlier = lowCloudBlendSaveOut();
      const loaded = await read();
      if (left) return;
      // A save refused while no screen was there to say so.
      const missed = takeLowCloudBlendFailure();
      if (missed || !loaded) setError(missed ?? LOAD_FAILED);
      if (earlier) {
        try {
          const data = await earlier.save;
          if (!left) {
            setServed(data);
            setError(null);
          }
        } catch (err) {
          console.error(err);
          if (left) return;
          lowCloudBlendFailureSaid(earlier);
          setError(earlier.failure);
          // The read above may have been answered from before the change landed.
          await read();
        }
        if (left) return;
      }
      // Released here too when the save answered between the first draw and this effect.
      busy.current = false;
      setSaving(false);
    }
    void load();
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
    const entry = sendLowCloudBlendSave(scope, setting);
    try {
      const data = await entry.save;
      setServed(data);
    } catch (err) {
      console.error(err);
      // A screen that has been left keeps the refusal for the next one to say.
      if (goneRef.current) return;
      lowCloudBlendFailureSaid(entry);
      setError(entry.failure);
      // The server may hold the change all the same, so it is read again before another press is taken.
      try {
        const data = await getLowCloudBlend();
        if (!goneRef.current) setServed(data);
      } catch (readError) {
        console.error(readError);
      }
    }
    busy.current = false;
    setSaving(false);
  };

  return {
    served, saving, error, save,
  };
}
