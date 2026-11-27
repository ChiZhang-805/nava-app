# NAVA Huawei client

Independent HarmonyOS Stage/ArkUI source targeting HarmonyOS 5.0.0 (API 12).
This is a **partial native client, not a release-ready port**. It contains a real
UIAbility, Hvigor project, HTTP adapter and authenticated journal flow. No WebView
or Android compatibility layer implements these screens. Huawei Health Kit,
push, camera, voice, AI chat/report, growth, shop and wardrobe are not implemented.
Their presence in the existing Web/iOS app is not evidence of Huawei parity.

## Implemented source and data flow

| Capability | Concrete implementation | Remaining boundary |
| --- | --- | --- |
| Existing-account password login | `Index.ets` → `NavaClient.signIn` → `auth-account-status` → GoTrue token → `profiles` | SMS/OTP/signup/reset/social sign-in absent; no live-account login executed |
| Session lifecycle | In-memory access/refresh tokens; single-flight refresh; one 401 retry; local logout clears immediately; epoch guard rejects old responses | No disk session persistence; Huawei secure storage not yet implemented |
| Main navigation | Home/report/assistant/growth/profile; original glyphs and centered assistant; system back returns through local history | Report/assistant/growth honestly show unavailable; drag navigation and native transition acceptance pending |
| Six manual records | Existing `mood food focus sport sleep face` keys, client validation, date selection, confirmation, stable UUID | Full optional-field editors, image attachment, timer, editing/deletion, daily completion animation absent |
| Save | `nava_save_journal_entry_v2` with timezone; only `PGRST202` falls back to `save_journal_entry`; confirmed row required | Real Supabase write not executed in tests; ambiguous network failure retains UUID and input for retry |
| History/detail | Authenticated `journal_entries` read, owner filter, stable descending date/creation order; 50-row pages and load more | Independent 50-row pagination is equivalent ordering, not Web's internal 500-row batch; no full historical aggregate claims |
| Settings/permissions | Account identity, records, logout and truthful permission disclosure | No fabricated permission status or Health Kit “connected” state; manifest declares only INTERNET |

No sample records, scores or points are supplied by the UI. In particular, the
old SwiftUI opt-in shell's hard-coded points are not copied. Manual focus duration
is stored with the existing `self-reported` focus metadata, no invented timer
start/end or task completion. Sleep uses the chosen wake-up date and explicit
bed/wake times to derive the actual user-reported interval and hours consumed by
the backend projection; no quality score or diagnosis is inferred. Only real server rows
show saved timestamps. Tokens and private response bodies are never logged.

## Build and test

Run from the repository root after `npm ci`:

```sh
npm --workspace @nava/huawei run prepare
npm --workspace @nava/huawei run resources:check
npm --workspace @nava/huawei test
npm --workspace @nava/huawei run doctor
npm --workspace @nava/huawei run build
```

`prepare` writes generated public client configuration from the canonical Web
`.env.native` and copies approved artwork byte-for-byte. Only the canonical URL
and anon/publishable key are accepted; service-role/provider keys are rejected.
No new environment key is requested. Generated configuration and resources are
ignored; source assets plus the deterministic copier are the rebuild inputs.
`build/brand-resources.json` records every source, destination and SHA-256 after
preparation/check, without credentials. Sixteen resources are byte-checked.

Install DevEco Studio with API 12 support and set `DEVECO_SDK_HOME` to the SDK
directory and `HVIGOR_PATH` to its actual Hvigor launcher (`hvigorw`, `hvigor`, or
the installed CLI JavaScript entry). The build runner then invokes:

```sh
hvigorw --mode module -p product=default -p module=entry@default assembleHap --no-daemon
```

Alternatively open this directory in DevEco Studio, run `prepare`, sync its OHPM
dependencies and build the `entry` target. Signing is deliberately unconfigured;
configure your developer profile in DevEco Studio for device installation, without
committing certificates or account credentials. The launcher is owned by the SDK,
not an invented wrapper bundled in this repository.

On the current Windows host, SDK and Hvigor were not found. `build` exits 2 with
an actionable diagnostic and creates no HAP. Portable tests compile only the
platform-local **TypeScript domain layer**, then exercise its actual methods with
mock HTTP transport. They do not run ArkUI, validate ArkTS SDK types, perform live
Supabase writes, or establish device compatibility.

## Visual mapping and outstanding acceptance

| Surface | Existing baseline and native mapping | Verification status |
| --- | --- | --- |
| Background | Web `auth-texture.jpg`, home `home-scene.png`; a single background expands through system area, interactive content stays in safe area | Resource bytes checked; native crop/safe-area screenshot pending |
| Mascot | Approved `home-idle-poster.webp` | Byte-identical static fallback; live home animation not ported |
| Six modules | Existing `option-two-icons/*.svg`, same six Chinese labels | Original assets; home metrics/scene interactions not yet at full parity |
| Bottom navigation | Original home/report/chat/tasks/profile SVG; 首页/报告/成长/我的; 50–52 square circles, 76–80 assistant, glyph 24, label 11, gap 5 | 320/340/359/360/375/390/430 source geometry budget checked; native rendering/200% text pending |
| Cards/type | `brand/tokens/core.json`: ink `#071827`, muted `#5e7e8d`, accent `#0b809f`, surface alpha .76; radius 28, body 17, section 16, page inset 20 | Token/source mapping only, not a pixel parity assertion |
| Login/keyboard | Original texture and serif wordmark; native editable fields and scroll container | Password-only flow; font fallback, wordmark/field anchors and keyboard differ from full approved Web flow and require visual acceptance |
| Record/editor/detail/settings | Same field names, time semantics, Chinese copy and glass tokens; native inputs | Basic native port; full notebook/handwriting/editor/detail layouts not yet ported |
| Empty/loading/error/permission | Real empty response; inline loading; safe local errors; declared INTERNET only | Logic/source checks; screen-reader/device screenshots pending |

Before shipping, capture **real DevEco emulator/device** screenshots for home,
six record editors, detail, settings, password login (keyboard open/closed),
permissions, empty history, loading, network error, expired session, and save
failure at 320/360/375/390/430 logical widths and large text. Compare with the
same baseline assets and tokens. No native screenshots or visual pass are claimed
for this change. Existing styles are references to preserve, not permission to
replace the full product with these partial screens.

## Sources and borrowing scope

Consulted 2026-11-27. Official documentation explains platform APIs; NAVA's code,
data contracts and approved assets define the product. No third-party component,
example application or image was copied wholesale.

| Source | Version / license | Used for |
| --- | --- | --- |
| [Huawei Stage project guide](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/start-with-ets-stage/) | Current guide; Huawei documentation terms; project explicitly remains API 12 | UIAbility, entry module and resource layout |
| [Huawei build-profile](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V5/ide-hvigor-build-profile-V5/) | Versioned V5 / API 12 documentation | Product/module targets, SDK boundary; no signing data copied |
| [Huawei HTTP guide](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V5/http-request-V5/) and [HTTP reference](https://developer.huawei.com/consumer/en/doc/harmonyos-references-V14/js-apis-http-V14/) | NetworkKit, API 12-compatible request API | One request object per call, timeout and mandatory destroy; no provider credentials on device |
| [Huawei immersive layout guidance](https://developer.huawei.com/consumer/en/doc/doccenter-capabilities/arkts-develop-apply-immersive-effects) | Current documentation; component safe area mechanism available before API 12 | Background-only safe-area expansion, controls retain system avoidance |
| [OpenHarmony app samples](https://github.com/openharmony/applications_app_samples) and [license](https://raw.githubusercontent.com/openharmony/applications_app_samples/master/LICENSE) | Repository master consulted; listed HTTP sample API 9; source Apache-2.0, media has separate restricted testing license | Studied project/API organization and licensing only; no sample code or restricted media incorporated |
| NAVA `journal.ts`, `growthRewardRpc.ts`, current SQL validator and `brand/tokens/core.json` | This repository's current canonical implementation | Own independent domain/API/UI implementation and byte-identical approved brand resources |
