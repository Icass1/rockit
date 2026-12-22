# Frontend migration progress

The previous migration log is preserved in the
[historical progress record](../archive/web/nextjs-refactor-progress.md).
Use the [frontend guide](../frontend/README.md) for current development entry points.

Record new refactor milestones here when required by the web engineering guide;
keep release-specific test evidence tied to its commit and target platform.

## Mobile UX follow-up — PR206

Library now uses one virtualized vertical scroll, with featured collections and
anchors in horizontal shelves. Search separates result categories into horizontal
shelves. Featured artwork and the animated hand/flame like presenter are shared
with desktop; mobile likes now persist through the existing authenticated API.
Radio uses a local Natural Earth SVG map on native and web, without map tiles or
a WebView. Friends prioritizes friends, requests, activity and listening sessions;
secondary destinations and destructive actions use contextual menus. Profile
photos use Expo gallery adapters and the existing upload contract. A new Android
build is required for the image-picker module. Display names remain outside this
change because the existing account contract exposes a username only.

Checks: web/native TypeScript, lint, production exports and focused regression
tests. Chromium verifies search scrolling and existing mobile destinations against
a local fixture backend. These checks do not establish physical iOS/Android
acceptance. Orientation-specific design work is deferred at the user's request.

Artist credit alignment follow-up: grid cards now request centered credits
explicitly and constrain their width to the cover. Row credits retain left
alignment and one-line ellipsis. Album headers explicitly center credits and allow
up to five lines, including long unbroken names.

## Official artwork, discovery and mobile ZIP export

Official collection artwork now lives in `packages/ui/assets`; native bundles use
local asset references and each web origin serves its own copies. The PWA caches
viewed artwork without adding all monthly covers to installation prefetch.
Radio map generation uses geographic antimeridian clipping at build time; the
runtime only renders SVG. Downloads is an icon beside Library view controls;
worldwide radio exploration follows Search results. Friends consumes the global
online count from the existing socket, with a shared semantic online color.

Library context menus can start collection selection. A bottom action bar exports
the selected public IDs through the existing ZIP endpoint. Browser downloads use
the authenticated binary client; native downloads stream to a temporary file and
open the OS sharing sheet. Cancellation and session changes abort work; partial
files are removed. Existing `react-native-safe-area-context` providers and shell
insets reserve space above system navigation; no fixed OS margins are introduced.

Verification covers real Chromium ZIP downloads with album and playlist IDs,
global presence, native stream cleanup/cancellation, error and stale-session
handling, TypeScript, lint and production bundles. APK sharing and iOS system
insets still require device acceptance. A native rebuild is required for sharing.

## Mobile layout and MediaSession regressions — PR212

Stats charts measure their containing card and fit all bars and sampled labels
without horizontal overflow. Radio preserves the SVG's aspect ratio. The mobile
shell owns the bottom inset once; page footers no longer repeat navigation-sized
padding. Collection playback moves into the compact search/action row. Transport
SVG fills use explicit theme colors, avoiding inherited Safari link colors.

Library combines featured collections and personal anchors in one horizontal
shelf, deduplicating builtins. Mobile Home keeps personalized discovery and omits
the featured shelf. Both Home renderers use a shared session-backed profile image
with a recoverable initial fallback. Web queue dragging shows the exact before or
after insertion boundary; keyboard reordering uses Alt + Up/Down. The destination
calculation uses queue occurrence IDs and preserves the current track.

Browser MediaSession commands are reasserted when real playback starts, including
between tracks without a logical pause and when the keepalive becomes active.
Relative-seek actions remain disabled. Playback and transition behavior is
unchanged. See [iOS playback](../frontend/ios-playback.md) for device acceptance.

Verification: mobile/web and test TypeScript, lint, production Expo/Next bundles,
portable/native component contracts and focused manager tests. Local Chromium
checks cover 31-bar charts at 320/390/430 px, one Library shelf, Home photos,
compact playback, map proportions, simulated safe-area layout, real audio command
registration and a persisted HTML queue drag. Fixture screenshots use synthetic
accounts/media. Physical iOS system controls/insets and Android device acceptance
remain unverified; tasks are in To Review.

## Foreground playback and mobile player review — PR212

Browser playback now silences late starts from inactive decks and expires stale
transition tails on foreground recovery without interrupting a valid crossfade.
Five new regressions cover suspended clocks/timers, retired decks, idle preloads
and inactive audio/video outputs; the adaptive playback suite passes 54 cases.

Mobile lyrics use measured line frames inside an unpadded wrapper, with enough
leading/trailing space to center the first and last lines. Player panels are
bounded to their visible snap point rather than the sheet's offscreen overdrag
area. The lyric font keeps a stable size across highlights to avoid rewrapping.
The shared header remains visible above the player, shows global presence to the
left of the logo and notifications to the right, and owns the only header copy.
Player artwork measures the space left by metadata and controls; larger bottom
tab actions remain reachable. Header, handle and panel dimensions use theme tokens.

Library uses one virtualized mixed feed, ordered globally by each item's library
addition time, with shared-playlist deduplication and the existing type filters,
grid/list toggle and selection/export flow. The feed retains library timestamps
instead of sorting each media type separately.

Chromium checks cover player geometry at 320/390/430 px, wrapped lyric centering
on open/resize/seek and mixed-library ordering/filtering/selection. Screenshots use
fixture content. Native/web TypeScript, lint and production bundles supplement
those checks; real iPhone lock/unlock and Android device acceptance remain open.

## Queue input, selection feedback and search follow-up — PR212

Mobile queue handles now use captured browser pointers in the PWA and the native
responder adapter in APK builds. Rows retain occurrence identity, show an insertion
marker, scroll near the viewport edges and preserve the selected song. Pointer
cancellation leaves the ordering intact; desktop/native keyboard accessibility
uses the same manager operation. Only the active drag disables swipe deletion.

Pending playback selection is separate from confirmed playing media: the mini
player publishes metadata and a loading indicator before collection/recommendation
requests complete. Stale requests, failures and account cleanup cannot retain an
old preview. A browser test verifies feedback within 500 ms against a two-second
fixture response; this does not claim shorter network or audio startup latency.

Mobile search invalidates previous work on input, clear and unmount. Desktop's
existing request-version guards remain in place. Featured headers now compose the
shared official artwork and list icon. Explicit badges use semantic filled-gray
backgrounds with a dark E on both renderers. Workbook translations include the new
touch reorder label in English, Spanish and French.

Verification includes persisted touch reordering in Chromium, late search replies,
featured icons, queue/search manager regressions, native badge rendering, TypeScript,
lint and the production mobile export. Opt-in screenshots cover the principal
mobile destinations and player panels against synthetic fixture data. Real-device
WebKit gestures and APK acceptance remain separate from these browser checks.

### Interactive radio exploration — PR 212

Mobile Radio now uses a full-screen vector map with one-finger pan, two-finger
pinch, zoom/reset controls and a persistent results drawer. Search stays above
the map; country matches focus located stations in the visible map area. Tapping
a station previews it before Play. The drawer and its virtualized list share one
scroll owner, so preview actions remain reachable while the panel expands.

Desktop retains Leaflet pan/zoom and now plots country results alongside saved
stations, with mouse/keyboard popups and Play. Both renderers share finite-coordinate
validation and deduplication; stations without coordinates remain in the list
instead of being assigned invented country-center positions. Translated map
controls are sourced from Vocabulary.xlsx and sizing stays in shared theme tokens.

Verification includes real Chromium CDP pan/pinch/drawer gestures, preview-before-play,
desktop mouse/keyboard popup playback, shared coordinate edge cases, both production
builds, TypeScript and lint. Screenshots use fixture stations. Physical iOS and
native Android gesture acceptance remains to be done on devices.

The mobile vector map now uses square Web Mercator geometry. The build generator,
station markers and country-focus calculations share the world size and projection;
poles are clamped to the finite Mercator latitude limit. This preserves rectangular
map navigation and keeps station positions aligned with the regenerated country paths.

### Shared listening circle — PR 212

Friends now opens with an interactive listening circle on desktop and mobile.
It shows up to six real friends, prioritizing people listening now, around the
current user's avatar. Selecting a person previews their current presence and
track; a separate action sends an invitation through the existing listening
manager. Offline users never display stale tracks as live activity. The empty
state opens friend discovery. Existing directories, requests, sharing, activity,
rankings and listening sessions remain available.

`packages/ui` owns the native-compatible component and selection hook. Both
applications supply scoped manager state and actions. The stage has no polling
or continuous animations; phone layouts stack the preview below the avatars and
wide containers place them alongside each other. Sizes/colors come from shared
theme tokens and new English, Spanish and French copy comes from Vocabulary.xlsx.

Verification covers portable and native component interactions, removal of a
selected friend, offline/empty states, explicit invitation payloads, desktop
keyboard selection and mobile layouts at 320, 390 and 768 pixels. Screenshots
use synthetic fixture identities. TypeScript, lint, theme/vocabulary tooling and
both production builds are checked separately. Physical iOS and APK acceptance
remains a device check; Chromium screenshots do not establish native rendering.

### Listening passports and shared emblems — PR 212

The listening circle and friend directory now open a listening passport on web
and mobile. The center avatar opens the current user's passport; desktop ranking
entries also link to friend profiles. Passports expose backend-provided listening
hours, recorded listens, streak, level/XP and earned emblem counts. They load only
on request through the existing authenticated friend-level/self-level endpoints.
Backend friendship authorization is unchanged. Account changes and late replies
cannot publish a previous account's profile.

`ListeningProfile` in `packages/ui` owns the shared view and bounded emblem catalog:
three highlights, nine items per catalog page, earned/all filters and an inspectable
description/progress for each emblem. The original RockIt! die, engravings and
shared palette now have one SVG source. Browsers use isolated SVG images; Expo
supplies its installed native SVG adapter and bundled logo. Gradient identifiers
are unique when the SVG adapter renders several emblems inline. No new package,
background polling or continuous animation is introduced.

Web composes the existing focus-managed Dialog; mobile composes its native Modal,
safe-area container and one scroll owner. Both retain current friend actions and
explicit listen-together invitations. Profile loads have error/retry states, and
missing/denied responses do not become fabricated zero-valued statistics.

Verification includes three portable profile tests, a native control test, two
manager contracts for account isolation/endpoints, and Chromium mobile/desktop
flows for hours, medal inspection/paging, retry, own profiles, keyboard access and
Escape/focus restoration. Existing circle tests also pass. Production builds,
application lint, frontend/test types and generated theme/vocabulary checks cover
the integration. Screenshots use synthetic fixture identities. Physical iPhone
and APK acceptance remains separate from these automated checks.

### Long-term emblem collection — PR 212

The backend catalog now has 615 emblems: 115 preserved identities and 500 new
objectives across 16 categories. Calendar anniversaries extend to twenty years;
25 secret milestones reveal their names and objectives only after a persisted
unlock. Six leagues use distinct silhouettes, shared palettes and category
engravings. The browser and Expo SVG adapter render the same artwork source.

The shared profile catalog adds horizontal family/league filters and retains
nine-item pagination. The older desktop comparison collection now paginates too.
Leaderboards request earned emblems and explicit collection totals, while full
profiles retain the catalog. This keeps locked objectives out of every friend's
ranking payload and avoids rendering hundreds of SVGs. No native dependency or
continuous animation was added.

Verification covers legacy award identities, translated copy, leap-year account
anniversaries, redacted secrets, batched grants/SQL shape, six distinct silhouettes,
a 615-item component fixture, native controls and Chromium filters on both hosts.
Both production builds and frontend/backend type and lint checks are included.
See [backend rules and limits](../backend/emblem-collection.md), including UTC
habit counters and optional PostgreSQL persistence acceptance. Screenshots use
representative fixture entries; artwork previews use the production SVG source.

### Annual recap stories — PR 212

The current user's listening profile now opens a shared annual story presenter.
A single existing Stats V2 request provides the calendar-year facts. Shared rules
produce a bounded artist countdown and conservative narrative templates; current
years are labeled in progress, and the previous year remains selectable. Web
uses the existing Dialog with a portrait stage; mobile reuses its Modal and safe
areas. Progress pauses on hold, explicit pause and app backgrounding; reduced
motion uses manual navigation. The presenter does not alter music playback.

Research, exact rules, data coverage and validation are documented in
[Annual recap](../frontend/annual-recap.md). Browser screenshots use synthetic history;
physical iPhone/APK background acceptance remains separate.

### Explicit marker proportions — PR 212

Replace the font-dependent explicit label with one shared filled vector silhouette:
12 px square, light gray with a dark cut-out glyph, without label padding or a
border. Web and native adapters render the same path and retain the translated
accessible name and positive-evidence policy. Existing DOM/native media-identity
checks and both app type checks pass; the browser preview measures 12×12 px.

### Prism medal inspection — PR 212

Shared miniatures now reserve a clipped family-motif field and remove the logo/
rank overlap. A browser-only, dynamically imported Three.js inspector builds
six beveled league forms with shared metal/enamel colors and raised family
contours. The reverse uses the existing profile name and persisted UTC date with
an engraved brand/rank texture. Rotation/zoom and keyboard controls render on
change; disposal and context-loss fallbacks preserve the lightweight catalog.
Native keeps a static preview without browser GL imports. See
[Prism medals](../frontend/prism-medals.md) for engraving and verification limits.

### Legend hierarchy and brand engraving — PR 212

Legend now has an expanded crystalline crown and seven raised side/crest facets,
with one shared silhouette/palette for miniatures and the browser viewer. The
reverse logo is a physical cut in the plate with preserved metal islands and a
recessed floor. The award date keeps its existing instant and omits the visible
timezone suffix. Text engraving remains texture-based. The inline preview uses
the production geometry and palette.

### Legend cavity and crystal topology — PR 212

Replace stacked wing silhouettes with one closed central cup and joined closed
crystal roofs. The front enamel and family motif sit inside a physical recess;
the polished rim descends into the face instead of stacking above it. Adjacent
crystals share their boundary edges, while enamel and reverse plates remain
inside the core. The original cut rear logo and award text are preserved.
Miniatures use the same separated core/well/crystal outlines. Diamond remains
queued for a separate color and facet refinement.

Verification: nine focused geometry/artwork/lifecycle checks and the native
profile control pass. Both production builds, strict UI/app/test types, app lint
and boundary/theme checks pass. Three Chromium inspector flows cover six
finishes, phone bounds, front/reverse, close/reopen and context-loss recovery.
The production-renderer demo also passes at 320 px without overflow. Physical
iPhone GPU acceptance remains separate.

### Legend medal finish and exact video inlay — PR 212

Refine only Legend with a rounded central outline, thin metal lip and almost
flush enamel field. Replace its smoothed tubular motif with the SVG loader's
exact planar stroke geometry, preserving video-icon corners and line proportions.
Both sides of each crystal now have a polished table and cut crown, joined
through a narrow belt. Eight instanced metal claws seat their roots on the rim.
Smooth roughness values differentiate the metal, enamel and crystal material. The cut reverse logo remains intact.

Geometry contracts cover closed crystal/cup topology, the shallow lip and planar
video inlay. The interactive preview uses the production renderer. Remaining
leagues stay outside this design pass; physical iPhone GPU acceptance is separate.

### Smooth Legend surface — PR 212

Remove the generated grain roughness map after visual review showed a cardboard-like
surface. Legend now uses uniform smooth material roughness, with a more polished
front field and inlay. Crystal cuts, metal claws and the reverse engraving remain.
The preview uses the same production material settings.

### Legend crystal silhouettes — PR 212

Remove the flat center belt from each crystal: front and rear facets now meet
directly at the equator. Each stone remains a separate closed solid with a small
clearance from its neighbors. Add two small rhombi beside the upper crown stone,
with proportionate depth and shared miniature/3D placement. Preserve the smooth
metal field, root mounts and reverse engraving.

The two new shoulder rhombi follow the frame angle and their depth clears the
front lip and rear plate, so they appear seated rather than as detached tips.

### Six-league medal collection — PR 212

Promote the approved Resonance prototype into the production inspector and give
each league its own construction: round bronze coin, silver rhombus, amber/gold
hexagonal jewel, teal platinum star, stepped blue diamond and violet pick-shaped
Legend. Shared shape data drives native/web miniatures and the browser geometry.
Preserve all 615 achievement identities and sixteen families; lower leagues use
precise family inlays and jewel leagues use restrained pavilion tints.

Keep the flat metal reverse with its original physical brand cut, bounded owner
text, persisted date and Roman rank. Proportionally fit the logo into narrow
plates and adapt Platinum text to its star. Replace former shard/belt/claw geometry
with closed front crowns and internal reflective pavilions. Diamond now has its
own blue palette distinct from Legend. No package or API change is introduced.

The event-driven viewer uses one canvas, local reflection cards and a 1.5 pixel
ratio ceiling for coarse pointers. The six-design Chromium review records at most
35 draw calls, under 15,000 triangles and five textures. Physical iPhone GPU
performance remains device acceptance. See [Prism medals](../frontend/prism-medals.md)
for construction, platform boundaries and verification.

Validation: closed-crown/flat-base contracts, 96-segment bronze roundness, exact
metal inlays and cut-brand containment pass for all six plates. Existing profile,
artwork, native controls, lifecycle and fallback contracts pass. Strict UI/app/test
types, both production builds, application lint and generated-theme/boundary checks
pass. Three real-browser app flows cover all six front/reverse views, keyboard
rotation, close/reopen, context loss and the mobile render-buffer ceiling. A
separate touch/DPR-3 gallery review checks all six leagues at the 1.5 ceiling and
320/390/768 px without overflow. No physical iPhone performance result is inferred.

### Filled family symbols on every medal league — PR 212

Replace the former thin engravings with sixteen original filled vector marks,
using one shared master for web/native miniatures and physical browser relief.
Keep the approved six constructions and reverse engraving. Add the symbol to
Gold, Platinum, Diamond and Legend, following their existing crown facets instead
of hiding it beneath the glass or enlarging a gem's table. Preserve open counters
and thin metal walls; exclude the relief from the glass refraction capture to
avoid repeated silhouettes inside the crystal.

Resolve artwork from the actual family scope before legacy visual variants, so
old session/time awards no longer show another family's symbol. Pass the scope
through shared profiles, the web collection and both platform fallbacks. No
achievement identity, API model, package dependency or translated copy changes.

Validation: 39 portable/DOM tests and one native control test pass. The geometry
contracts cover all sixteen symbols across all six leagues: complete projected
area, finite and bounded meshes, open video counter, outward top faces and
positive clearance above every crown facet. Original brand containment, closed
gem topology, inspector lifecycle and profile filters remain covered. Strict
UI/web/mobile/test types, both production builds, application lint and generated
theme/boundary checks pass. Static marks were visually reviewed at 16/24/84 px.

The production-renderer gallery checks six symbol-bearing fronts and the reverse,
plus 320/390/768 px bounds. Touch/DPR-3 review retains one canvas, a 1.5 pixel-ratio
ceiling, at most 37 draw calls, fewer than 16,000 triangles and five textures for
the measured clock/video marks. These counts do not establish physical iPhone
frame rate. Safari/iPhone GPU acceptance remains a device check.

Three compiled-app Chromium flows also pass: six front/reverse finishes, keyboard
rotation, close/reopen, context-loss fallback and phone bounds/render-buffer cap.

### 64 families and 903 persistent achievements — PR 212

Expand the collectible system from sixteen to 64 families, with 384 family/league
artwork combinations. Preserve the previous 615 definitions byte-for-byte in their
identity/goal/title/variant/rank fields and add 288 achievements: six increasing
ranks for each of 48 new families. Add distinct original filled symbols for all
new families, reusing the approved six die/gem designs and physical relief path.
The single selected canvas, reverse engraving and mobile pixel-ratio cap remain.

New evidence covers four listening windows, seven weekdays, four fixed seasonal
month groups, five special dates, six kinds of calendar diversity, three rotation
patterns, eight saved-library counters and eleven sharing counters. Use only
persisted play/library/recommendation records. Calendar diversity does not imply
consecutive listening, and account age does not imply active years. Preserve
library awards after deletions and deduplicate recommendations by their actual
sender/recipient/item semantics. Three additional batch statements serve all 48
counters; summary reads now use seven fixed statements for any user/badge count.
No database migration, provider inference, polling or new dependency is added.

Expand the backend scope contract and regenerate shared DTOs. Add all 432 copy
keys to Vocabulary.xlsx in English, Spanish and French and regenerate vocabulary
types/fallbacks. Both profile hosts discover the expanded families from API data;
render only nine collection entries per page. Portable coverage exercises a
903-entry catalog, all 64 family filters and every symbol over all six crowns.

Validation: 758 backend tests and 43 subtests pass; 14 optional integration cases
skip without configured services. Ruff and strict Python/UI/web/mobile/test types
pass. The focused portable/DOM suite passes 88 tests, native controls pass, and
the web test command passes. Both production builds and application lint pass.
Three compiled-app Chromium flows exercise new habit/library/rotation/sharing
symbols on all six finishes, front/reverse, keyboard rotation, close/reopen and
context-loss recovery. PWA checks cover phone bounds and render-buffer caps.
The preview exposes all 64 symbols over four pages and fits 320/390/768 px.
Touch/DPR-3 review measures at most 37 calls, fewer than 16,000 triangles, five
textures and one canvas at the 1.5 cap for the measured flower mark. These are
resource counts, not physical iPhone frame-rate measurements. Live PostgreSQL
persistence and physical iPhone/native GPU acceptance remain separate.

### Contain Diamond and Legend family relief on flat gem tables — PR 212

Reduce family symbols specifically on Diamond and Legend and center them within
the usable flat face. Share the placement between native/web SVG miniatures and
the physical browser relief. Preserve glyph proportions, gemstone cuts, materials,
reverse engraving and the remaining league layouts.

Geometry contracts cover every family on both flat tables, including thin
sidewalls and open counters: no vertex reaches a sloped facet, with at least
0.75 SVG units of edge clearance. Normalize projected-area checks by scale so the
whole symbol remains present instead of being clipped. The 75 focused geometry
and artwork tests pass, as do strict UI/web/mobile/test types, application lint
and boundary/theme checks. Production-renderer review covers the reported
playlist-sharing symbol, another broad video mark, and 320/390/768 px bounds.
No API, dependency or platform-integration change is involved.

### Match Gold/Platinum inset hues and halve the Platinum family symbol — PR 212

Give the inset between the gemstone and frame a satin material in Gold and
Platinum. Use the existing league face/shadow palette for a dark gold-brown Gold
field and dark blue Platinum field. Lower metalness keeps those colors visible
under the studio lighting instead of reflecting a near-black environment.

Reduce Platinum's family mark to 50 percent of its former width/height, preserving
its center and proportions in both SVG miniatures and physical browser relief.
The reverse engraving and the Diamond/Legend flat-table placements remain. No
new geometry, textures, theme literals, dependencies or API changes are added.

Validation: production-renderer review covers Gold/Platinum fronts, oblique
rotations, reverse views and 390 px bounds. One canvas and the existing resource
budget are retained. The 75 geometry/artwork contracts and strict UI/web/mobile
types pass; generated-theme and frontend-boundary checks pass. Physical device
GPU acceptance remains separate.

### Integrate Prism collectibles into profile detail navigation — PR 212

Open a dedicated medal detail view when selecting a profile miniature. Compose
one shared header, stage, objective/progress copy and orientation controls across
desktop, PWA and native. Keep collection filters, pagination and scroll position
mounted while inspecting. Desktop reuses the native Dialog and restores focus;
Back/Escape returns to the profile before dismissing it. Native uses the same
Modal, safe areas and Android Back semantics. Key the complete profile by
account/target and the native viewer by medal/owner/theme.

Keep the 3D stage outside scrolling content and scroll only the bounded metadata.
Cancel touch scrolling without blocking the document pointer listeners used by
OrbitControls. Let CSS own the canvas bounds, update only the render buffer, and
fit the camera to portrait/landscape while preserving relative zoom. Add one
narrow studio reflection card and a soft rim light. Rendering remains event-driven,
with one live scene, bounded pixel ratio, context-loss fallback and retry.

Native iOS/Android lazily load react-native-webview 13.16.1 and the offline HTML
asset generated from the exact shared Three.js renderer. No duplicated model or
native GL implementation is introduced. Validate sequenced bridge messages, keep
owner text out of executable HTML, reject stale instance replies, deny remote
navigation/file access/shared cookies, pause drawing on background and recover
from renderer/process failure. Frontend CI checks the generated asset byte for
byte. A new native client build is required for the WebView module.

Validation: 81 geometry/artwork contracts, 8 focused portable/DOM tests and all
19 native contracts pass. The existing web Node suite passes (26 test files).
Twelve production Chromium flows cover six front/reverse finishes, context loss,
keyboard/focus return, profile/collection/recap regressions, real vertical touch
rotation and pinch without page scrolling, and 320×667/390×844/844×390/768×1024
bounds. Production web/PWA builds and iOS/Android Hermes exports succeed; both
native packages contain the exact 951,988-byte local viewer. Platform source-map
checks exclude the other app/platform. Strict frontend/test types, application
lint, formatting, generated-theme and boundary checks pass. Captures use fixture
profiles. Physical WKWebView/Android gestures, GPU performance and native binary
installation remain device acceptance; exports and Chromium do not prove them.

### Compact medal stories, overlay controls and measured rarity — PR 212

Replace the visible instruction line and three text buttons with a two-icon stage
overlay: flip to the opposite face and reset. Preserve accessible labels, keyboard
instructions, touch targets and gesture isolation. Reduce the footer to a name,
one restrained story and a league/date-or-progress/rarity row. Share editorial
names and stories for all 64 families in EN/ES/FR across collection/detail hosts,
with Roman tiers and original secret redaction. Award keys, goals and dates stay
unchanged.

Add holderPercentage to the generated badge contract. After award synchronization,
one global SQL aggregate counts all registered users and distinct persisted award
holders in a consistent snapshot, including zero holders. Project percentages
without per-user/per-medal queries or additional API calls; do not expose holder
identities. Format exactly two decimal places in the selected language. Unknown
rarity stays hidden; errors propagate instead of producing fabricated zeros.

Validation: 763 backend tests and 43 subtests pass; 14 optional persistence cases
skip without services. Five new rarity contracts cover the SQL snapshot, empty
population, users without awards, batch size and synchronization order. Eleven
focused portable/DOM tests and two native control flows pass, along with all
strict frontend/test types, Ruff/Pyright, application lint, formatting, theme and
boundary checks. Twelve production Chromium flows cover the compact controls,
profile/recap regressions, six designs, context loss, touch/pinch isolation and
phone/tablet/landscape bounds. Both production web builds and iOS/Android Hermes
exports pass; the offline renderer is regenerated for the new contract. Captures
use fixture users and percentages. Physical native GPU/gesture acceptance and live
PostgreSQL persistence remain separate.

### Contextual EN/ES/FR workbook and product-copy audit — PR 212

Review the complete vocabulary and preserve Excel translation automation. Correct
900 existing cells across 480 keys, fill all 754 missing formula caches, and add
78 translated interface/singular-story keys. All 754 original formula addresses
and TRANSLATE fallbacks remain. Guard reviewed wording with an exact English
source match so Excel recalculation retains context and new source text resumes
automatic translation. Keep Logs in Spanish, musical bookmarks as French repères,
playlist/radio terminology consistent, notification messages translated, and
singular medal objectives grammatically correct. Preserve original achievements,
secret redaction, targets and award dates.

Move remaining inline UI labels, accessible names, queue/offline notifications,
featured metadata and collection counts to vocabulary; replace the mobile home
component's English dictionary. Apply selected-language number/date formatting in
profiles, leaderboards and mobile statistics. Add workbook integrity/formula tests
and extend the AST copy guard to conditionals, templates, configuration labels,
notifications and formatting locales. Run the workbook guard in the frontend gate.
See docs/i18n/vocabulary-review.md for the review scope and Excel workflow.

Validation: all 763 backend tests and 43 subtests pass (14 optional service cases
skip), along with 151 portable/frontend tests, all 19 native contracts and 313 web
Node tests. Six compiled-app browser flows use the actual workbook in EN/ES/FR
on desktop and PWA, checking localized hours, singular stories, zero rarity and
3D loading. Strict app/UI/test types, application lint, root Ruff/formatting,
workbook/tooling, theme/boundary and local renderer checks pass. Production
desktop/PWA builds and the 3,761-module PWA platform-isolation check pass.

### Restore mobile Player UI vinyl artwork after migration

Add a touch-visible cover/vinyl selector to song artwork using the existing
EN/ES/FR vocabulary. Preserve the device preference through overlay close/reopen,
PWA reload and native restart. Restore asynchronously without overriding a newer
user choice, serialize writes and retain in-memory control if storage fails.
Keep videos and radio on their existing artwork surfaces.

Render the record from portable primitives with the desktop proportions, grooves,
round album label and spindle. Reuse shared recording/album identity so adjacent,
backwards and shuffled songs from the same album retain their disc and angle.
Drive only a transform: ramp to a steady turn, coast on pause and resume from the
same angle. Native uses the animation driver; both renderers stop when hidden,
backgrounded or reduced motion is enabled. Clean up animations and subscriptions.
Use the saved offline cover and preserve vinyl in the full-screen artwork view;
only the visible surface animates. No audio transport, queue, MediaSession,
backend endpoint, native dependency or translation key changes are introduced.

Refine the shared like affordance in the same follow-up: the selected hand is one
closed, solid white contour with no palm cut-out. Replace the detached flame icon
with an organic layered fire envelope, warm glow, counter-moving flicker and
rising embers around the hand. Preserve a brief hand gesture and a finite burst;
initial/hydrated likes do not ignite. Respect reduced motion and backgrounding,
stop clocks after the burst/unmount and retain controlled/disabled behavior.
Use the same vectors and native-capable animation presenter across clients.

Share the global presence indicator and show it only above one confirmed online
user. Keep the mobile logo centered with an empty layout slot when hidden; hide
both glyph and count. Unknown/zero/one counts remain absent. The backend already
counts unique user IDs across sessions, so opening mobile and desktop alone does
not reveal a second user. Live WebSocket updates drive the shared presentation.

Validation: all 160 portable/frontend tests and 23 native tests pass. Four
production Chromium flows cover desktop/mobile white liked hands, finite fire,
live online counts 1→2→1, vinyl rotation/coasting/resume, cover switching,
preference reload, full-screen artwork with the underlying clock stopped, reduced
motion and phone/tablet/landscape bounds. Strict app/UI/test types, application
lint, formatting, vocabulary/theme/boundary checks and workbook tooling pass.
Production desktop and PWA builds succeed; the PWA maps 3,769 modules without
other-platform imports. iOS/Android Hermes exports validate the native adapters;
physical device animation smoothness remains device acceptance. Captures use
fixture media and users. All labels reuse existing EN/ES/FR vocabulary.

### Installed iOS PWA bottom surface and outlined likes

Correct the document underlay as well as the navigation inset: app routes paint
html/body and browser theme color with the footer surface, while the React root
keeps the content background. Set the same gray before JavaScript starts and
request a non-translucent Apple status bar to avoid the reported standalone
viewport offset. Preserve the single safe-area inset and native geometry. Keep
normal service-worker activation without interrupting playback. See
`docs/frontend/ios-pwa-safe-area.md` for the evidence and device acceptance gap.

Give the shared selected hand a black contour around its closed white fill;
preserve the finite layered fire, controlled like state, reduced motion and
presence behavior. No user-facing copy, vocabulary keys or API contracts change.

Validation: strict application/UI/test types and application lint pass. Production
desktop and PWA builds pass, including the 3,769-module platform-isolation check.
Seven production Chromium flows cover desktop/mobile likes and presence, vinyl,
the existing 34 px inset, initial document colors with scripts blocked, and a
modeled region outside React followed by reload and rotation. These checks do
not verify the OS-owned area of a physical installed iPhone PWA; that remains
device acceptance. All 161 portable/frontend tests, 23 native tests and 26 web
Node test files pass. Vocabulary, theme, renderer and boundary checks also pass.

### Integrate the approved shared like gestures

Keep one RockitLikeButton for desktop, the installed PWA and native mobile.
Match the approved 28 px white hand with a black outline and the narrower fire
(66% width, 88% height), anchored behind the hand near the flame base. Three
small vertical hops accompany the 1.5 s fire burst on like. Unlike uses two
subtle lateral sways over 700 ms and no fire. Keep the application burst finite,
reset motion on interruption, and stop animations on unmount, backgrounding or
reduced motion. Preserve controlled/disabled actions and vocabulary labels.

Validation: shared like component and native appearance contracts pass, along
with strict UI/application/browser-test types and application lint. Production
desktop/PWA builds and both production browser flows pass, including actual
vertical like motion, both unlike directions and final rest without fire. No
physical iOS/Android device is available for animation smoothness acceptance.

### Collection favorites and mobile settings follow-ups

Add shared collection-song traversal and like state for desktop/mobile menus.
Read every page and nested collection once, deduplicate songs and show unlike-all
only when every song is liked. Filter already-liked IDs before the add POST;
use bounded DELETE batches for unlike. Keep actions running when the menu closes,
stop further account mutations on session change, and refresh liked state after
completion or partial failure. Load menu membership only while the menu is open.
Fix individual unlike persistence in both managers by using DELETE rather than
calling the add-only POST while changing only the client-side liked state.
Expose the action on albums/playlists, featured Library shelves and collection
artwork (long press plus a visible options button). Suppress browser text/image
callouts on music surfaces while preserving text input selection.

Load mobile statistics once per filter key instead of twice on initial mount.
Ignore stale responses and replace an indefinite wait with a 30-second error/retry
state. Give PWA transitions an actual range input and full-width layout, with
immediate local updates and persisted values. Native keeps its platform slider
and existing transition capability policy.

Move /storage into the authenticated app shell without changing its URL. Restore
Rockit header/navigation/player, add an offline catalog hero, count/size summary,
search and cards, and give the native directory browser the same page spacing.
Add both collection action labels to Vocabulary.xlsx in EN/ES/FR and regenerate
runtime vocabulary/type artifacts while preserving existing formula caches.

Validation: strict app/UI types, lint, vocabulary and boundary checks and production
web/PWA compilation. No local regression suite was run for these follow-ups, as
requested; PR CI remains the release gate. Manual browser review confirms one stats request, an adjustable range input,
storage shell/content and collection label changes with stateful fixture responses.
Physical iOS/Android checks remain unavailable in this environment.

### PWA viewport geometry after device feedback

The device confirms that the gray background reaches the bottom, but navigation
still sits above excessive empty space. Size the exported document and React
root with supported dynamic viewport units, retaining the 100% fallback and
single safe-area inset. No native layout, navigation row height or guessed
status-bar compensation is changed. Verify geometry with a shortened ancestor
height in a browser; actual installed-iPhone positioning remains acceptance.

### Featured collection actions and responsive offline catalog

Route the six virtual Rockit collection IDs through a shared collection HTTP
adapter on desktop, mobile web and native. Read featured snapshots instead of
sending virtual IDs to database collection endpoints; validate the resulting
collection/queue DTOs. Bulk favorites, queue resolution and offline list downloads
now use the same transport. Keep account-scoped featured snapshots in the existing
offline metadata cache.

Use the complete mobile media context menu for collection headers and lazily loaded
featured/pinned shelf cards. Preserve featured artwork in the menu. Add existing
media to playlists by ID, expanding virtual lists into their song IDs; hide actions
that cannot persist or share a virtual list as a database resource. Keep regular
song, album and playlist actions and the existing footer geometry.

Publish successful offline audio writes immediately, without waiting for optional
artwork; cap artwork fetches at ten seconds and prevent stale artwork from reviving
a deleted/replaced record. Refresh the storage catalog on write/delete notifications,
page focus and foregrounding. Saved rows play the selected song followed by the
remaining visible saved songs, with deletion on a separate control. Show download
dates and actual browser persistence status, with an optional persistence request.
Do not invent eviction dates: IndexedDB audio has no app expiry timer, and browser
storage APIs expose no per-file deletion deadline. Add all five labels to the
EN/ES/FR workbook and regenerate vocabulary artifacts, preserving formula caches.

Validation: web/mobile types, mobile lint, production Next.js and Expo web builds,
portable bundle/import boundaries and vocabulary validation. Three focused transport
and offline-write regressions pass. Production PWA browser review uses real virtual
IDs rather than database playlist IDs: full header/shelf menus, bulk like/unlike,
adding featured songs to playlists, list download, live catalog updates and saved-song
queue progression pass. Physical iOS/Android playback and browser eviction behavior remain
device checks; the footer was confirmed by the user and is unchanged here.

### Missing lyrics and moderated LRCLIB source suggestions

Replace the bare unavailable-lyrics message in desktop and mobile players with a
centered, borderless layout that blends into the lyrics panel. Offer an external
LRCLIB link, a numeric recording-ID field, localized validation and a pending-review
confirmation. Share parsing, submission and stale-response guards between the two
presenters; keep plain lyrics visible when synchronized lyrics are unavailable.

Extend existing LYRICS requests with a structured source suggestion. Resolve the
exact LRCLIB ID through the provider abstraction using a bounded API request and
the existing LRC parser. Only the server may populate the recording metadata and
lyric snapshot. Creation stores the pending request without overwriting provider
lyrics or associating the source. Admin review previews the exact recording ID,
artist, album and snapshot. Accepted source snapshots become the player's source;
rejected/pending requests have no effect. Existing revision/audio-bound timing
corrections continue to apply only to their compatible source. No schema migration
or new moderation role is needed. Imported lyrics do not currently retain LRCLIB's
external IDs, so explicit ID resolution uses LRCLIB's API rather than guessing a
local primary key.

Add the new copy to Vocabulary.xlsx in EN/ES/FR and regenerate vocabulary and shared
models. Checks cover ID validation, source lookup, rejection/acceptance routing,
read-only proposal preparation and accepted-source playback, plus web/mobile types,
lint, production web/PWA compilation and vocabulary/import boundaries. Production
browser review covers both centered players, invalid-ID recovery, pending submission
and the admin preview. Backend suite: 774 passed, 14 skipped; targeted source/correction
checks: 32 passed. Physical iOS/Android and PostgreSQL persistence checks require their
respective devices/test database.

### Provisional source lyrics and grouped device downloads

Use the source snapshot already saved in a LYRICS request immediately for its
author while review is pending. Authenticate the lyrics viewer and scope provisional
reads to that user, song and pending status. Keep accepted sources available to all
users. Show a pending label and refresh after submission; while provisional lyrics
are displayed, recheck review status every 30 seconds on both players. Approval
retains the snapshot; rejection atomically removes its lyric content from the request,
retaining the source-ID audit reference, and restores the previous source. Original
provider lyrics and unrelated timing corrections are not overwritten. Update the
source-proposal copy in all three workbook languages and regenerate the pending
context DTO. Keep the centered, borderless lyrics layout.

Turn the PWA storage catalog into Albums, Playlists and Songs views. Use locally
saved metadata for album groups, preserve collection references with each list
download, and retain all memberships when the same song is downloaded again.
Drill into groups, search track/artist/album names, play the selected song followed
by the visible group, and order albums by disc/track. Keep unique byte totals,
per-song deletion, saved dates and persistence information. Old ungrouped files
remain reachable. Compact the heading so the list is usable on narrow screens.
Fix the recursive offline-library refresh listener found during this work. No
footer geometry changes or IndexedDB schema migration are needed.

Validation: production Next.js and Expo web builds; application/UI/test types,
web/mobile lint, Ruff/Pyright, vocabulary and portable import/bundle checks.
Backend suite: 776 passed and 14 optional tests skipped. Focused moderation checks
cover author isolation, rejection cleanup and previous-source restoration; offline
checks cover grouping, disc/track order and multiple saved playlist memberships.
Production Chromium review verifies immediate lyrics, approval/rejection refresh
on both players, album/playlist browsing, group queue order, search, offline browsing
and a narrow phone viewport. Physical iOS/Android and PostgreSQL persistence checks
still require their respective devices/test database.

### Public sharing and anonymous playback

Allow anonymous visitors to browse the application shell, home catalog, search,
albums, public playlists, artists, radio and lyrics. Keep account pages in a nested
layout that renders a translated sign-in prompt without redirecting. Preserve
private-playlist visibility and authenticated mutations, downloads, personal
history, server queues and WebSocket access. Optional authentication retains valid
owner/contributor visibility and treats missing or expired sessions as catalog
viewers; database errors still propagate. Public home data uses only community
recommendations.

Add Copy link to media menus. Songs and videos use `/?media=<public UUID>` to
replace the playback queue and open the player after session/queue initialization.
Album and playlist links retain their collection routes. Anonymous queues use local
queue operations and public collection resolution, including complete collections,
shuffle, repeat, reordering and track transitions. Keep browser playback active for
guests and reset queue ownership on account changes. Wait for startup before an
early collection Play click. Render the expanded player on narrow and short screens.
Skip account-only playlist suggestions for guests and translate sharing feedback in
all three workbook languages.

Validation: production Next.js build, web lint, mobile/web types, frontend fixture
types, vocabulary/import-boundary checks, Ruff and Pyright. Web suite: 319 passed;
focused queue/sharing suite after the startup fix: 40 passed. Backend suite: 790
passed, 14 optional persistence tests skipped. Production SSR smoke checks include
anonymous account routes without redirects and authenticated first-render data.
Seven Chromium checks cover shared songs/videos at 1440×900, 390×844 and 900×400,
collection views and local playback, next-track progression, copied links, anonymous
account prompts, an early Play click during session loading and signed-in shared
queue replacement. Physical devices and a dedicated PostgreSQL server were not
available for verification.

The footer's leading More Options button now opens the current song, video or
station's media menu. Reuse the Copy link action for public playback links and
reset open menu state when the current media changes. The button is always visible,
uses a translated accessible name and supports keyboard activation. Validation:
production build, web typecheck/lint, frontend fixture types, 20 focused SSR/sharing/
menu tests and all seven public-sharing Chromium flows. The desktop, phone and
short-landscape flows activate the footer menu with Enter and verify copied song
and video URLs contain the current media's `?media=` identifier.

### Open follow-up batch: downloads, mobile motion and administration

Keep this batch in a draft PR against develop; do not merge or close it while the
user is adding tasks. Initial export fixes return an actual tagged audio attachment
when only one audio file is resolved, retaining ZIPs for larger selections. Both
browser clients and native sharing honor the response filename and MIME type.
Expose Content-Disposition through CORS, resolve virtual featured list IDs before
export, and offer the export action in mobile collection menus. Retain cancellation,
size bounds, session checks, source bytes and temporary-file cleanup. Generalize
existing ready-notification copy through the EN/ES/FR workbook.

Task checklist (also maintained in the draft PR):

- [ ] Verify direct single-song exports and mobile featured-list ZIPs in production previews.
- [ ] Preserve visible mobile lyrics across portrait/landscape changes.
- [ ] Improve the admin page and track Android builds generated through GitHub.
- [ ] Deliver administrative notifications for new requests.
- [ ] Complete the supported metadata-request review/application flows.
- [ ] Make admin statistics table columns sortable, including request counts.
- [ ] Add reversible mini-player dragging; change tracks only on release.
- [ ] Animate streak flames with daily shape/color progression and reduced-motion support.
- [ ] Stage annual-recap reveals while keeping the final summary static.

Initial validation: eight backend export checks, shared filename/ID resolution and
native streaming/sharing checks. Production build and runtime review are in progress;
this entry is not a claim of completed browser or physical-device acceptance.

## Mobile interaction and admin follow-ups — PR234 (open draft)

Single-song exports now return audio rather than ZIP, preserving the server's
attachment name and MIME type in both browser and native adapters. Mobile featured
menus resolve virtual lists before exporting. Multiple songs retain ZIP export.

Mobile lyric data survives orientation changes while the measured scroll viewport
is recreated and recentred. Mini-player horizontal dragging moves artwork and
credits only, commits on release, supports reversal/cancellation and leaves the
transport controls stationary. Shared streak flames gain daily warmth and four
silhouettes; decorative animation stops in the background or with reduced motion.
Shared recap stories stage their title/rank/artwork/copy and respect pause; the
final summary remains static.

Admin work prioritizes GitHub Android build history and direct authenticated APK
downloads, with manual uploads collapsed below. Accessible tabs share a consistent
workspace header. It also adds sortable route/user/IP statistics,
request inbox notifications for current administrators, and application of reviewed
metadata before acceptance. Rockit, YouTube Music and Spotify implement the local
metadata capability. Remote artist/album reassignment must resolve uniquely to an
existing imported provider record; unsupported providers and legacy cover-art
proposals return errors instead of being marked applied. Genre corrections are
stored independently of provider refreshes through core migration 10. Metadata
forms send changed fields only; mobile's nonfunctional free-text lyrics metadata
field is removed in favour of the existing lyrics correction/source workflows.
Nullable model defaults generated for older cached responses preserve compatibility.

The draft targets develop and must remain open for the user's additional fixes.
Validation evidence and configuration details are tracked in the PR and
[Android build history setup](../admin/android-build-history.md). Browser emulation
is not physical iOS/Android acceptance; the previously confirmed footer layout is
unchanged.

## Word-synced lyrics moderation

Lyrics corrections now retain word text, start and end times through proposal,
approval and playback. Both metadata editors expose timed words, while the web
admin preview uses the same word timing as playback. The requests inbox loads
filtered pages from the API and keeps the list visible when a review fails.

## Sync engine shell and library (S0 web, S1 library page)

`WebSyncProvider` in the app layout runs the shared `SyncProvider` with one
IndexedDB database per account, reconnecting and flushing the outbox when the
page is shown again or back online and flushing it when hidden. `SyncShell`
adds the first-login screen, the rejection toast and a development-only
diagnostics panel. Sign-out wipes the synced copy once the server confirms it.
The library page now reads the synced library through `useLibrary`; the server
sends only the frame, top albums are a remote query and the offline route
renders from the synced copy.

Checks: web typecheck, lint, unit tests, production build and the SSR smoke
test; frontend unit, component and React Native suites; backend unit suite.
Not yet verified in a browser against a running backend, on the PWA or on the
APK.

## First sync gates the whole app

The first sync copies the whole account, and every feature will read from it,
so `SyncBootstrapGate` now renders its progress full screen in place of the
app until the copy is complete, instead of an overlay over the content area
that left the header, navigation and player usable. The screen's copy speaks
of setting up Rockit rather than the library.

Checks: web typecheck, lint and unit tests; the gate's component tests; the
frontend and React Native suites. Not yet checked in a browser.

## Sync engine playlists and albums (S1 web)

The playlist and album pages render `SyncCollectionClient`, which reads the
synced copy through `useCollection`; the server sends only the frame (link
preview metadata still comes from the server). A collection outside the
library is subscribed while its page is open and stays cached on the device
afterwards. `SyncCollectionPager` feeds the existing virtual list, nested lists
and in-list search from the synced rows, so these pages no longer call
`getCollectionItems`. The library playlists offered by the context menu, the
download card and library drag and drop come from `useLibraryPlaylists`;
`playlistManager` no longer fetches or holds them. Playlist writes still go
through REST until they move to commands.

Not carried over: the per-user expanded state of nested lists (the REST
`expanded` flag is not in the synced rows yet, so nested lists start
collapsed), and the not-found page for an unknown id (the page stays on its
placeholder).

Checks: workspace typecheck, web lint, unit tests, production build and the SSR
smoke test; frontend unit and component suites. Not yet verified in a browser
against a running backend, on the PWA or on the APK.

## Sync engine playlist and library writes (S1 web)

Playlist rename and create, add to playlist (context menu, library drag and
drop, similar songs), remove from playlist, and library add and remove
(context menu, radio) call the sync domain commands through
`playlistManager` and `libraryManager`, which also keep offline membership of
downloaded songs in step. Changes show at once; a rejection is reported by the
sync rejection toast. Provider search results still go through REST, which
adds them to Rockit first, and the playlist image stays a REST upload.

Library drag and drop takes drops only on playlists the viewer owns, checked
against the synced playlists rather than a request at drop time, so the
pending state on the target is gone. Views still read from REST (radio, library
song search, featured lists) refetch through the old local events, which the
web dispatches once the server's rows change after a command.

The REST routes and `Http` methods no client calls any more are deleted:
playlist update, delete, contributors and enable/disable entry, and library
remove, with the `playlist_renamed`, `playlist_deleted` and
`library_media_removed` WebSocket messages.

Checks: workspace typecheck (web and mobile), web lint and unit tests;
frontend unit tests; backend lint, types and tests, including the sync
integration and two-client tests against a local PostgreSQL. Not yet verified
in a browser against a running backend.

## Instant library page

Opening `/library` paints the library in the first frame, before the network
answers and before the synced copy is read:

- The server renders the first view of the library (up to 100 items per kind).
  A normal load waits at most 500 ms for it, then falls back to the placeholder.
- The service worker keeps that page in `rockit-documents-<build>` and answers
  the next navigation with it. Its own request (`x-rockit-snapshot`) also gets
  the slow parts: top albums, navigation pins and the streak.
- The page renews its copy once per visit, when the shown data changes, and when
  it is hidden with changes pending. A new build prepares its copy on install.
- The kept page is private: signing in, signing out and an expired session
  delete it, and a renewal in flight at that moment cannot restore it.
- Its queue and session are provisional: shown at once, then loaded again from
  the server before any media is prepared.

To keep another page, add its path to `SNAPSHOT_PATHS` and render the
`rockit-snapshot` mark in it.

Checks: workspace typecheck, web lint, frontend unit suites, production build
and SSR smoke test, and desktop Chromium with a real account against a local
production build. Not yet verified: the deployed site, Safari and Firefox.
