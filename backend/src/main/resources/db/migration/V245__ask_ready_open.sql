-- Ask PhotoCast's ready-question press counter (docs/engineering/ask-follow-ups-plan.md §4, "The
-- press counter"): one row per (UK civil day, ready question, reader role), counting how often a ready
-- answer was opened. Opening one asks no Claude and costs nothing, so without this nothing records whether the
-- answers bought ahead of every forecast are ever read.
--
-- opened_on is the Europe/London civil date the open was counted on.
--
-- question is the ReadyQuestion name ("BEST_NEXT"). A name this build no longer knows is ignored when
-- the figures are read.
--
-- reader_role is ADMIN or PRO_USER (a plain string), taken from the caller's authority, so the owner's
-- own presses can be told from anyone else's.
--
-- opens is only ever raised by one atomic UPDATE (opens = opens + 1), so presses that arrive together
-- are all counted. The unique constraint is what makes the first open's insert race safe: the loser of
-- two concurrent inserts gets a unique violation, which the application treats as "the row exists now".
--
-- No reader is recorded beyond the role: there is no user column, on purpose.
--
-- No pruning yet: at most one row per question and role per day.
CREATE TABLE ask_ready_open (
    id          BIGSERIAL PRIMARY KEY,
    opened_on   DATE        NOT NULL,
    question    VARCHAR(40) NOT NULL,
    reader_role VARCHAR(20) NOT NULL,
    opens       INTEGER     NOT NULL DEFAULT 0,
    CONSTRAINT uq_ask_ready_open_day_question_role UNIQUE (opened_on, question, reader_role),
    CONSTRAINT ck_ask_ready_open_non_negative CHECK (opens >= 0)
);
