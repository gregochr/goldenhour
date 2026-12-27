import { useCallback, useState } from 'react';

/**
 * A number the open reader panel refetches its sub-region state on, in place. It is bumped when the Lite limit is
 * saved (which also changes every row's {@code overLimit}, so the list is read again) and when a save lands behind a
 * reopened panel.
 *
 * @param {() => Promise<void>} refreshUsers reads the list again
 * @returns {{policyVersion: number, rereadSubRegions: () => void, handlePolicySaved: () => void}}
 */
export default function useSubRegionVersion(refreshUsers) {
  const [policyVersion, setPolicyVersion] = useState(0);
  const rereadSubRegions = useCallback(() => setPolicyVersion((v) => v + 1), []);
  const handlePolicySaved = useCallback(() => {
    void refreshUsers();
    rereadSubRegions();
  }, [refreshUsers, rereadSubRegions]);
  return { policyVersion, rereadSubRegions, handlePolicySaved };
}
