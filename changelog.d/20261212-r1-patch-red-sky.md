### Fixed — the far-cloud R1 prompt patch matches the Red Sky wording again

Replacement 5 of `scripts/far-cloud-p1/r1_system_prompt_patch.md` quoted the sky prompt's old "ideal canvas for fiery sky" phrase, which #1903 renamed to "red sky", so `replay_set.py build-r1` refused to build the R1 prompt and the folder's two PatchTest checks failed; the old and new text now say "red sky", with the patch's intent unchanged.
