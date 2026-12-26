### Fixed — small faults on Operations: Cost trends, Model Config, run progress, simulations

Changing the Cost trends period keeps the period buttons in place with focus, date labels no longer overlap or run off
the chart on a phone, the period buttons fit their card, and a Retry that works leaves focus on the period button.
A model switch still being saved when you come back to Model Config holds that run type as "Switching..." until it
answers, and says so if it failed; a busy switch keeps focus. The live run progress keeps its stream and rows when the
window crosses 1000px or a job is opened, and Dismiss below 1000px no longer drops focus to the page.

In the simulation tools, spaces in a warning's latitude or longitude are no longer read as 0 and a double press sends
one warning. After a topic switch that fails, or two answered out of order, the server is asked what it holds, and a
failed topic switch is said beside its own row. Focus stays put after a failed warnings reload or Retry pressed from a
button, and the topic list is out of the tab order while simulation is off.

A model switch is waited for 90 seconds, then said to have possibly been made; one refused while you were away is said
when you return, and sign-out forgets both. A failed simulation switch that got no answer says so, and whether the
state shown may be out of date; pressing its message no longer sends it again, and a panel reopened before a switch
lands reads the state again. Weather warnings moves focus only if you are still in the panel when the answer arrives.
