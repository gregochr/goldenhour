### Refactor — TopicDailyLogJob's long methods become named steps

The nightly Coming-up topic log's tide method is split into named steps, and each topic family's reader (DUST and
STORM_SURGE, INVERSION_CALC and MIST_CALC, SNOW, SPRING_TIDE and KING_TIDE, AURORA and NLC) moves into a small plain
class the job constructs; the rows written, their order and the log messages are unchanged. The Checkstyle size and
complexity budget falls by 4 for this file (298 to 294 on main as of this change).
