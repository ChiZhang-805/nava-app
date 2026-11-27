# Android native candidate

Independent Kotlin/Compose project; application ID `health.nava.android.preview`.
Building it is opt-in and does not replace the existing Capacitor application.

## Implemented code

- Email/password login follows `auth-account-status`, Supabase Auth and `profiles`.
  A missing profile uses the same insert/23505 race handling as Web.
- Session/password remain in memory. Process death requires login. Authenticated
  operations serialize refresh and retry once on 401. Logout cancels active HTTP,
  clears user data and rejects stale account responses through an epoch guard.
- Six journal categories load in stable 500-row pages, owner-scoped with RLS.
  Network/permission errors remain distinct from successful empty results.
- Basic manual mood, face self-observation, focus, sport, sleep and food forms
  validate fields, numbers, dates and times and show a review before saving.
  Sleep preserves both dates and actual elapsed duration. Focus saves `elapsedMs`
  for existing reports without asserting `taskCompleted`.
- Saves use the timezone-aware `nava_save_journal_entry_v2` with a stable UUID;
  only `PGRST202` permits `save_journal_entry` fallback. Receipt owner/id/category/
  date/version are checked before success. No fabricated scores or completion.
- Homepage category counts, record list/detail and settings use real session/data.
  Five-entry navigation preserves 首页/报告/成长/我的 and the center conversation icon.
  Android back returns from editor/detail; settings open actual app permissions.

## Explicit gaps

No native OTP, registration/reset, phone/social login, encrypted persistent
session, onboarding/profile editing, record edit/delete, images, AI/voice,
weekly report/chart, growth tasks, notification, Health Connect or wearable
integration. All six forms are basic: advanced optional nutrition/mood/sport/face
fields and media are not yet editable or fully represented in record detail.
No release signing/store upload. Native candidate is Chinese-only.
Editor drafts are retained through request failures, but are not yet restored
after activity recreation or process death; leave/rotate behavior needs parity work.

Final motion, drag navigation, daily celebration, continuous-corner matching,
auth fields and dialog styling still require native visual acceptance. The
candidate must not replace production until these gaps are addressed. Report,
AI and growth destinations show explicit unavailability, never fake content.

## Visual inheritance and evidence

`NavaDesign.kt` uses approved glacier tokens from `brand/tokens/core.json`, 28dp
cards, 16dp card inset/section spacing and 20dp page inset. Navigation has equal
width/height 50–54dp ordinary targets at 320–430dp widths, 76–80dp center entry,
24dp glyphs, 11sp labels, 5dp glyph/label gap and >=4dp center clearance.
Only content consumes system/IME insets; the background is painted once.

Approved Web home scene/texture and iOS mascot are byte copies; icons retain
the Web SVG paths as Android vectors. `brand-resources.json` records original
hashes and vector conversion hashes. No third-party visual component or artwork
was imported. Android font rendering, IME and system-settings screens use native
APIs; this is not a claim of rendered pixel parity or Liquid Glass support.

## Build and test

Pinned baseline: JDK 17, Gradle 8.11.1, AGP 8.7.2, Kotlin/compiler plugin 2.0.21,
Compose BOM 2024.12.01, compile/target SDK 35, minimum SDK 26. Versions align with
the existing Android toolchain, not an assertion of current store compliance.
Only public Supabase identity is read from `apps/web-mobile/.env.native`.

```sh
npm --workspace @nava/android run native:build
npm --workspace @nava/android run native:test
npm --workspace @nava/android run native:visual
node tools/verify-native-assets.mjs
```

The runner uses process `JAVA_HOME`, `ANDROID_HOME` or SDK `local.properties`;
Gradle cache stays inside NAVA unless CI supplies `GRADLE_USER_HOME`. Missing
JDK/SDK exits 2 without a placeholder artifact.

2026-11-27: the actual API, journal contract and navigation geometry sources
and session-operation sources compiled with portable OpenJDK 17.0.2/Kotlin
2.0.21, and **16 JUnit tests passed**. The session boundary tests cover a
successful refresh followed by a failed request, retention of the rotated
refresh token, and at most one refresh attempt per operation.
Tests use fake HTTP responses, no production writes. Evidence:
`NAVA-App/Build/TestRuns/native-jvm/evidence.json` and per-platform compile/test logs.
This does not compile/render Compose: full SDK build and instrumentation remain
unverified locally. Included Compose tests check compact bounds and selection
semantics; run on emulator/device before accepting visuals.

For the same SDK-free check, run `node tools/verify-native-jvm.mjs` with process
`JAVA_HOME` and `NAVA_JVM_TOOLCHAIN_DIR`. The latter contains Maven Central jars
named `kotlin-compiler.jar` (kotlin-compiler-embeddable 2.0.21),
`kotlin-stdlib.jar`/`kotlin-script.jar`/`kotlin-daemon.jar` (2.0.21),
`kotlin-reflect.jar` (1.6.10), `trove4j.jar` (1.0.20200330),
`coroutines.jar` (kotlinx-coroutines-core-jvm 1.6.4), `annotations.jar` (13.0),
`json.jar` (20240303), `junit.jar` (4.13.2), `hamcrest.jar` (hamcrest-core 1.3).
This compiles the actual API/contract/geometry production files and tests;
it does not compile ViewModel/Compose or validate lifecycle behavior on-device.

## Sources consulted on 2026-11-27

No sample code copied; borrowed scope is API/architecture, not appearance.

| Source | Version / license | Borrowing |
| --- | --- | --- |
| [Compose architecture](https://developer.android.com/develop/ui/compose/architecture) | Current official guide; docs CC BY 4.0, samples Apache 2.0 | ViewModel and unidirectional state |
| [Compiler setup](https://developer.android.com/develop/ui/compose/setup-compose-dependencies-and-compiler) | Kotlin 2.0+ guide, pinned 2.0.21 here | Matching compiler plugin |
| [Window insets](https://developer.android.com/develop/ui/compose/system/insets) | API 35 guidance | Safe-area/IME layout |
| [android/compose-samples](https://github.com/android/compose-samples) | `main` reviewed on date above; [Apache 2.0](https://github.com/android/compose-samples/blob/main/LICENSE) | Architecture/test patterns; no imported source |
| [Kotlin release](https://github.com/JetBrains/kotlin/releases/tag/v2.0.21) | 2.0.21 / Apache 2.0 | Compiler pin |
