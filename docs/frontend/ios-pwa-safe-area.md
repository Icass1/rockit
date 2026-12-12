# Installed iOS PWA: bottom surface

The navigation already includes `safe-area-inset-bottom` once. The earlier
34 px browser regression verified that inset and its color inside the CSS
viewport. It did not verify the installed iOS surface outside that viewport;
passing it was insufficient evidence that the black band was fixed on iPhone.

## Document and launch configuration

WebKit can paint outside application content from the page background. Keep
`html`, `body`, `#root`, and `theme-color` on the header/content background.
Paint only the bottom safe-area inset on `body` with the navigation surface
color in app routes, in both themes. Authentication and standalone utility
routes use the content background throughout. Initialize these colors in the
exported HTML before React loads.

The PWA requests `black-translucent` so the status bar uses the document's
header background. Preserve the separate bottom inset color and the existing
single navigation inset; do not add guessed screen-height compensation.

The generated shell cache includes the changed HTML and manifest. Preserve the
normal service-worker update lifecycle and active playback; do not force a
reload while music is playing. Startup metadata is applied when the installed
PWA opens again after its update becomes active.

## Verification and remaining device acceptance

Unit tests check the initial shell, launch metadata, idempotent generation,
runtime theme updates, cached startup, and network fallbacks when cache storage
is unavailable. Browser flows check the initial document colors with application
scripts blocked, then separate header and bottom inset colors after reload and
rotation. These checks do not emulate Safari's OS-owned surface.

Physical iPhone verification is still required: open the updated installed PWA
from a cold start, navigate between app pages and the full-screen player,
background and resume, and rotate where supported. The status bar must match
the header. The bottom surface must
match the navigation gray, with one home-indicator inset and no extra black
band. Also check a keyboard open/close and both themes. No iOS device or
simulator is available in this execution environment.

## References

- [WebKit: Designing Websites for iPhone X](https://webkit.org/blog/7929/designing-websites-for-iphone-x/)
  describes safe-area backgrounds and `viewport-fit=cover`.
- [WebKit 313800](https://bugs.webkit.org/show_bug.cgi?id=313800) describes an
  installed PWA's shorter visual viewport with `black-translucent`.
- [WebKit 301994](https://bugs.webkit.org/show_bug.cgi?id=301994) records related
  standalone viewport and bottom-background behavior across iOS versions.

## Viewport height follow-up

An earlier iPhone capture confirmed the gray underlay but showed navigation
raised above an oversized gray area. Explicitly size html/body/root with 100dvh
where supported instead of inheriting a potentially shorter percentage-height
chain. Retain the percentage fallback and one actual safe-area bottom inset.
This targets root geometry rather than removing the home-indicator protection
or adding guessed pixel offsets. Device confirmation of the resulting position
is still required.
