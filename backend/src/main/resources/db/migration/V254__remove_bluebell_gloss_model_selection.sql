-- The bluebell region gloss is removed: its text was replaced by the live hot topics before serving, so nobody
-- saw it. The run type stays in RunType so any old job_run / api_call_log rows still load.
DELETE FROM model_selection WHERE run_type = 'BLUEBELL_GLOSS';
