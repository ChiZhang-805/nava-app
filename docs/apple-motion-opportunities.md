# Apple motion patterns for NAVA

Research date: 2026-11-27. This is a product mapping, not a request to place glass or motion everywhere. The app should share one motion character: immediate response, direct manipulation, interruptible movement, soft boundaries, and short spring settling.

## Shipped foundation

- Bottom navigation: press, scrub across tabs, release to commit. A single Liquid Glass lens follows the finger, stretches slightly with speed, snaps to a target, and preserves ordinary tap and keyboard behavior.
- App navigation: a deliberate left-edge swipe follows the finger and returns through NAVA's own history stack. A short or vertical gesture cancels without leaving the app.
- Accessibility: Reduce Motion removes spring timing and refraction movement; increased contrast switches the glass feedback to an opaque high-contrast surface.

## Recommended application map

| Priority | NAVA surface | Apple interaction pattern | Recommended behavior | Guardrail |
| --- | --- | --- | --- | --- |
| P0 | Global headers and bottom dock | Scroll edge effect | Soft blur/fade appears only when content scrolls underneath floating controls | One edge effect per scrolling view; never stack glass backplates |
| P0 | More menu and contextual actions | Source morph | The ellipsis glass control expands from its own position into the menu and collapses back to the same source | Keep the menu anchored; no unrelated full-screen zoom |
| P0 | Bottom sheets | Direct manipulation + projected momentum | Sheet follows the grabber one-to-one, resists upward overdrag, and dismisses by distance or downward velocity | Always keep buttons/Escape as alternatives; busy sheets cannot dismiss |
| P0 | Home pull-to-refresh | Rubber-banding + haptic threshold | Mascot and content track the pull with resistance; one selection haptic occurs when the refresh threshold arms | Never refresh from a tiny incidental movement |
| P1 | Calendar week/month expansion | Matched geometry | Selected day, month title, and calendar notch retain identity while the week smoothly expands into a month | Preserve the same selected date and avoid text crossfades that jump |
| P1 | Widget arrangement | Lift, drag preview, insertion feedback | Long-pressed widget lifts into transient glass, neighbors spring aside, and the drop target highlights continuously | Drag has keyboard buttons and announcements as equivalent controls |
| P1 | Wardrobe and shop product cards | Zoom/shared-element transition | Product image and card geometry expand into detail, then return to the same source position | Use only for an item-to-detail relationship; keep transitions interruptible |
| P1 | AI chat composer and attachments | Context morph + continuous progress | The add button grows into its attachment choices; uploading media keeps a stable thumbnail with progress | Do not glass the message content layer; never replace status text with motion alone |
| P1 | AI streaming response | Content transition | New text reveals in stable line blocks with a subtle opacity/position transition; interruption stops immediately in place | No typewriter delay that slows reading; Reduce Motion uses immediate text |
| P2 | Save, sync, copy, and record completion | Symbol effect + sensory feedback | Checkmark draws once and a light success haptic confirms; failed actions use a restrained shake plus text | Reserve celebration for meaningful milestones, not routine taps |
| P2 | Charts and weekly reports | Staged data reveal | Line/area grows in reading order after data is ready; selecting a point lifts its value into a transient lens | Data values and labels exist without animation; never animate fake progress |
| P2 | Empty/loading states | Progressive disclosure | Skeletons preserve final geometry; the mascot can make a quiet loop only for waits longer than a moment | No indefinite spinner on blank content; avoid simultaneous competing loops |

## Motion tokens to standardize before the second wave

- Immediate press response: 70–100 ms.
- Short state transition: 160–220 ms.
- Navigation settle: 260–360 ms, interruptible spring.
- Drag tracking: one-to-one until a boundary, then rubber-band resistance.
- Haptics: selection only when a target or threshold changes; success/warning only after a meaningful result.
- Distance and velocity both matter for dismissal/navigation so a short fast flick can succeed while a slow accidental move cannot.

## Sources

- Apple Human Interface Guidelines: Motion, Gestures, Feedback, Drag and Drop, Loading, Progress Indicators, Scroll Views, Sheets, and Liquid Glass.
- WWDC18: Designing Fluid Interfaces.
- WWDC25: Meet Liquid Glass; Get to know the new design system; Build a UIKit app with the new design; What’s new in SwiftUI.

