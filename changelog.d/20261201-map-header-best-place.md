### Fixed — the map view header names the best place it rates

The map view's header read, for example, `Poor 5★` over a view whose places topped out at 4★: the star was the best
place in the whole window, wherever it was, and the blue and golden hours beside it were for a different, unnamed place.
The header now shows the Plan card's own Best line: the best place within reach, named, with its star and, where a drive
time is known, `best 4★ Sycamore Gap within 45 min`, or `best: no clear pick` where none is named. A selected place's light is named `at <place>`
before the blue fact; the light facts no longer carry a hidden place clause.
