# Multi-platform repository contract

## Decision

NAVA is a monorepository of independently engineered platform applications. The
repository shares the parts that must remain semantically identical—API and data
contracts, event names and payloads, backend behavior, product specifications,
and brand identity—without forcing Web, iOS, watchOS, or Android to share UI
components or a rendering stack.

This document defines the target layout, ownership boundaries, build contract,
and release provenance. It does not claim that every planned vendor integration
or native rewrite is complete.

## Canonical layout

```text
apps/
  web-mobile/       React/Vite application and Web-owned tests
  ios/              native iOS workspace under App/ (required by Capacitor)
  watchos/          watchOS companion application
  android/          existing Capacitor app; native/ owns opt-in Compose candidate
  huawei/           independent HarmonyOS Stage/ArkUI candidate
  xiaomi/           independent Android/HyperOS Compose candidate
backend/
  supabase/         configuration, migrations, Edge Functions, backend tests
contracts/          cross-platform API, data, events, capability schemas
brand/              approved logos, mascot source, color/type/asset guidance
docs/               current product and engineering contracts
tools/              build, test, migration, preview, release and deploy tooling
dist/               generated root release staging; never source
```

The exact high-value Web source paths are:

- `apps/web-mobile/src`
- `apps/web-mobile/public`
- `apps/web-mobile/index.html`
- `apps/web-mobile/.env.example`, `.env.review`, and `.env.native`
- `apps/web-mobile/vite.config.ts`
- `apps/web-mobile/tsconfig.json` and `tsconfig.node.json`
- `apps/web-mobile/package.json`

The iOS workspace is `apps/ios/App/App.xcworkspace`; its application sources remain
under `apps/ios/App/App`, tests under `apps/ios/App/AppUITests`, and visual baselines under
`apps/ios/VisualRegression`. watchOS source is owned by `apps/watchos`, not hidden
inside the Web package.

## Ownership rules

### Shared by contract

- Authenticated account identity, consent, privacy, and deletion semantics.
- Supabase schema, Storage boundaries, Edge Function request/response behavior,
  and migration history.
- Stable event identifiers, payload schemas, dates/units, error categories, and
  capability negotiation.
- Product requirements, acceptance criteria, copy intent, and accessibility
  outcomes.
- Approved brand marks, mascot identity, source artwork, and usage rules.

### Platform-owned

- Navigation, layout, motion, typography realization, system materials, safe
  areas, keyboard handling, and accessibility implementation.
- Framework and platform adapters (React DOM, Swift/SwiftUI/UIKit, watchOS, or
  Android APIs).
- Platform-specific lifecycle, permissions, background execution, notification,
  health, share, camera, and speech implementations.
- Platform visual tests and real-device acceptance evidence.

Sharing a contract does not require copying a Web component into a native app.
Conversely, visual similarity does not permit a platform to invent a different
data or consent contract.

## Root command contract

The repository root is the stable command surface. Root npm scripts orchestrate
platform packages and shared gates, while the Web package owns its direct Vite
entry points. Existing command names such as `dev`, `build`, `build:pages`,
`build:hosting`, `build:native`, `verify`, and the targeted visual/test commands
remain callable from the root.

Root `dist/` is a replaceable release-staging result produced by the orchestrator.
The Web package may create an intermediate package-local build, but publishing,
native sync, and artifact verification consume the explicitly staged root
artifact. Tests and tools must resolve paths from their owned package or an
explicit repository root; they must not depend accidentally on the caller's
current working directory.

`tools/` owns the former root `scripts/` content. CI, package scripts, native
project references, and documentation use `tools/...`; adding a second legacy
`scripts/` path is not a compatibility strategy.

## Canonical Web build and publication

`.github/workflows/web-canonical.yml` is the canonical GitHub build definition:

1. Check out one exact canonical source commit.
2. Install the root lockfile with `npm ci`.
3. Build the ChatGPT Sites artifact through `npm run build:hosting`.
4. Verify the Sites worker/asset identity and stage the artifact.
5. Build the GitHub Pages artifact through `npm run build:review` from the same
   source commit.
6. Verify production authentication boundaries.
7. Write `source.json` into both artifacts and upload them with the source SHA in
   the artifact name.

The provenance file records `sourceRepository`, `sourceCommit`, `sourceRef`,
`workflowRun`, and `generatedAt`. A local archive name, successful compilation,
or workflow definition is not release evidence without this provenance and a
verified public endpoint.

### Existing public destinations

- ChatGPT Sites remains
  `https://nava-app-preview-cz.chizhang1031.chatgpt.site` and must reuse the
  project ID in `.openai/hosting.json`.
- GitHub Pages remains
  `https://chizhang-805.github.io/nava-app-preview/` and is generated into the
  existing `ChiZhang-805/nava-app-preview` repository.

The preview repository is a generated one-way mirror, never a source of code.
The workflow overlays a manual-dispatch Pages artifact without deleting or
recreating the remote repository. Cross-repository publication requires the
`NAVA_PREVIEW_REPOSITORY_TOKEN` secret. If it is missing, the publish job fails
with an explicit message while retaining the canonical build artifacts.

GitHub Actions does not currently have a supported ChatGPT Sites deployment
credential/tool in this repository. CI therefore creates and preserves the exact
Sites artifact but does not claim publication. An authorized release operator
must deploy that artifact to the existing Sites project through the supported
Sites channel, then verify the public URL and source provenance. Never create a
new project to work around missing access.

GitHub billing or usage limits can prevent any job from starting. Do not retry in
a way that incurs unapproved cost, and do not describe an unstarted or blocked
workflow as passed.

## Native CI paths

Native workflows and tools use the final paths directly:

- `apps/ios/App/App.xcworkspace`
- `apps/ios/App/App.xcodeproj`
- `apps/ios/App/App/NativeUI`
- `apps/ios/App/AppUITests`
- `apps/ios/VisualRegression`
- `apps/watchos`
- `tools/test-ios-auth-keyboard.sh`
- `tools/ios-visual-diff.swift`

Root npm commands remain the public entry point for Capacitor sync and release
checks so the canonical Web artifact is staged before native consumption.
Signing, TestFlight upload, HealthKit, WatchConnectivity, notifications, and
background behavior remain device/toolchain boundaries rather than CI inference.

## Independent native candidates and vendor status

`apps/android` preserves the existing Capacitor application. Its `native/`
project is an independently compiled, opt-in Compose candidate; `apps/xiaomi`
owns its own Gradle app and Kotlin UI/API sources. `apps/huawei` owns a Stage
UIAbility, ArkUI pages, HTTP transport and Hvigor project. These are real source
implementations, but a source tree and portable tests do not establish a working
APK/HAP or pixel-equivalent native UI.

The [detailed parity contract](multi-platform-parity.md) traces Auth, journal,
navigation, AI, permissions, error states and approved visuals to actual sources.
The shipping WebView is the product baseline; partial SwiftUI placeholder pages
are explicitly not a feature/visual reference for native ports.

| Capability | Current status |
| --- | --- |
| Generic Android/Capacitor application | Existing shell and packaged Web product preserved |
| Independent Compose applications | Android/native and Xiaomi candidates; Auth, manual records, details and basic navigation |
| Independent HarmonyOS application | Stage/ArkUI candidate; Auth, manual records, details and basic navigation |
| Native pixel parity and device acceptance | Pending; component contracts are not screenshots |
| Huawei Mobile Services adapter | Not implemented |
| Huawei push/account/health credentials and device suite | Not configured or verified |
| Xiaomi proprietary services | Not implemented |
| Xiaomi push/account/health credentials and device suite | Not configured or verified |

Do not label a generic Android build as Huawei/Xiaomi support. Vendor support is
complete only when source, isolated credentials, vendor-console configuration,
automated contracts, and real-device acceptance evidence all exist.

`npm run android:native:build` and `npm run xiaomi:build` compile their own Gradle
projects; corresponding `:test` commands run JVM contracts. `npm run huawei:test`
runs portable domain/HTTP contract checks; `npm run huawei:build` requires the
actual DevEco toolchain and does not substitute TypeScript checking for ArkTS
compilation. The manual `.github/workflows/platform-clients.yml` is a repeatable
Compose build/test entry, not a release workflow. It has not been silently run
around the existing GitHub billing block.

## Verification after a layout change

Run from the root after integration:

```bash
npm ci
npm run build
npm run build:hosting
npm run sites:artifact:test
npm run build:review
npm run build:native
npm run native-preview:test
npm run backend:verify
npm run ios:verify:portable
```

Then run targeted visual suites such as `navigation:gestures:visual`,
`layout:sweep`, and `ai:layout:visual`, inspect their images, and confirm:

- no runtime request still targets root `/src` or an obsolete root `public`;
- root `dist` contains only the staged artifact expected by the command;
- Sites includes `server/index.js` and `.openai/hosting.json`;
- Pages includes `404.html`, `.nojekyll`, and `source.json`;
- native sync consumes the intended canonical Web build;
- both public URLs retain real authentication and the canonical Supabase project;
- no workflow, tool, Xcode path, or document still relies on `scripts/`,
  `ios/App/App.xcworkspace`, or root `supabase/`.

External publication, Apple signing, vendor SDK enrollment, model availability,
and production backend deployment require separate evidence at their real
boundaries.
