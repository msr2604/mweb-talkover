# Pilot: USWDS 3.14.0 checkbox vs plain HTML checkbox (2026-12-06)

Page: `fixtures/checkbox.html` (2 USWDS checkboxes, 2 native checkboxes).

## iOS VoiceOver (iOS 27.2 Simulator, Safari) — swipe right each line
```
Pilot start Heading level 1 main, Landmark
USWDS fruit Form start
Apple Checkbox unchecked Double tap to toggle setting.
Pear Checkbox checked Double tap to toggle setting.
Native fruit Form start
Plum Checkbox unchecked Double tap to toggle setting.
Fig Checkbox checked Double tap to toggle setting.
Pilot end end, main
```
USWDS and native read the same. One stop per checkbox.

## Android TalkBack (TalkBack 17.0, Chrome 145, Android 17 emulator) — swipe right each line
```
USWDS fruit
Apple. Check box            [hint] Double-tap to toggle
Apple
checked. Pear. Check box    [hint] Double-tap to toggle
Pear
Native fruit
Plum. Check box             [hint] Double-tap to toggle
checked. Fig. Check box     [hint] Double-tap to toggle
Pilot end
```

## Observations (to recheck before reporting)
1. TalkBack stops twice on each USWDS checkbox (the checkbox, then its label alone). Native checkboxes: one stop.
2. Double-tapping the extra label stop toggles the checkbox, but TalkBack announces nothing.
3. Unchecked boxes are read without "not checked" for both USWDS and native (likely TalkBack 17 default verbosity, not a USWDS issue).
