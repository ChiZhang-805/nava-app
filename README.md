# NAVA multi-platform repository

NAVA uses one canonical repository for independently engineered platform apps.
Platforms share backend APIs, persisted data contracts, event schemas, product
specifications, and approved brand assets. They do **not** have to share UI code,
layout primitives, or navigation implementations.

The repository layout and ownership contract are documented in
[`docs/multi-platform-repository.md`](docs/multi-platform-repository.md).

## Repository map

| Path | Ownership |
| --- | --- |
| `apps/web-mobile` | React/Vite mobile Web application and the default iOS WebView UI. See the [Web feature map](apps/web-mobile/README.md#feature-ownership). |
| `apps/ios` | iOS project with Capacitor-required `App/` workspace nesting and partial SwiftUI |
| `apps/watchos` | watchOS companion source and resources |
| `apps/android` | Existing Capacitor Android app, plus independent opt-in Compose candidate under `native/` |
| `apps/huawei` | Independent HarmonyOS Stage/ArkUI candidate with Auth and manual journal flows |
| `apps/xiaomi` | Independent Android/HyperOS Compose candidate with Auth and manual journal flows |
| `backend/supabase` | Supabase migrations, Edge Functions, configuration, and backend tests |
| `backend/algorithm`, `backend/deploy` | Algorithm data tooling and the Aliyun SMS relay source |
| `contracts` | Cross-platform API, event, and data contracts |
| `brand` | Approved cross-platform identity and mascot source assets |
| `tests` | Cross-platform and integration contract tests |
| `tools` | Build, verification, migration, release, and deployment tooling |
| `docs` | Current product, platform, backend, release, and acceptance documentation |

`apps/android` is not a claim that Huawei or Xiaomi vendor SDKs are
implemented. Dedicated Huawei Mobile Services, Xiaomi push/account/health SDK
adapters and their device acceptance suites remain unimplemented until their
code, credentials, and real-device evidence exist.

## Root commands are the stable entry point

Run commands from the repository root. The root `package.json` is the
orchestrator and delegates Web work to `apps/web-mobile`; callers and CI do not
need to change to a platform-specific working directory.

```bash
npm ci
npm run dev
npm run build
npm run verify
```

The Web package also has its own build entry point for platform-focused work,
but release automation must use the root orchestrator so contracts, provenance,
and platform gates stay consistent. Root `dist/` is a replaceable release-staging
directory, not source and not an independently maintained app.

For local review only, `?demo=1` may bypass login. Public builds require real
authentication and the canonical Supabase project. Copy
`apps/web-mobile/.env.example` to the appropriate untracked local environment
file; never commit service-role or model-provider secrets.

## Public Web release

On 2026-12-12 the owner retired ChatGPT Sites. GitHub Pages is the sole
canonical public Web release, built from a clean pushed source SHA:

- GitHub Pages: <https://chizhang-805.github.io/nava-app-preview/>

`.github/workflows/web-canonical.yml` builds the deploy-ready Pages artifact
through `npm run build:review` and writes `source.json` provenance containing
the source repository, exact commit, ref, workflow run, and generation time.

GitHub Pages continues to use the generated public repository
`ChiZhang-805/nava-app-preview`; it is never a development source. CI
publication to that repository is manual-dispatch via `workflow_dispatch` and
requires the cross-repository secret `NAVA_PREVIEW_REPOSITORY_TOKEN` (or an
authorized local one-way overlay push from `nava-app` to `nava-app-preview`).
Verify the public URL, real login gate, and `source.json` commit after every
authorized release.

## Apple platforms

The root commands remain stable after the path migration:

```bash
npm run cap:sync:ios
npm run ios:verify
npm run ios:prepare:release
```

The native workspace is `apps/ios/App/App.xcworkspace`; watchOS sources are owned by
`apps/watchos`. iOS/Watch signing, HealthKit, WatchConnectivity, background
behavior, and TestFlight still require macOS/Xcode plus real-device acceptance.
Windows or a passing Web build cannot prove those boundaries.

## Android, Xiaomi and Huawei candidates

The candidates have platform-owned UI, networking, resources and tests. They
currently cover a bounded subset of the shipping product; they are not full
ports. The detailed [feature and visual matrix](docs/multi-platform-parity.md)
separates the shipping iOS WebView from partial SwiftUI and the new candidates.
Approved artwork and contract semantics are reused; native screenshot parity
and SDK build results must be recorded separately from source checks.

```bash
npm run platforms:verify
npm run platforms:doctor
npm run android:native:build
npm run android:native:test
npm run xiaomi:build
npm run xiaomi:test
npm run huawei:build
npm run huawei:test
```

Android/Xiaomi compilation needs JDK 17 and Android SDK 35. Huawei compilation
needs DevEco/Hvigor and the declared HarmonyOS SDK. Platform READMEs document
exact prerequisites and references. The manual `Native Platform Candidates`
workflow compiles debug Compose candidates and runs JVM tests; it does not
publish them or establish visual/device acceptance. The existing Capacitor
Android build remains `npm run android:build` after native Web preparation.

## Backend and contracts

Supabase source lives under `backend/supabase`. Cross-platform clients consume
the same authenticated account model and the versioned contracts in `contracts`.
Database migrations remain append-only. Do not deploy migrations, Edge
Functions, production seeds, or access-policy changes merely because a frontend
build passed.

Useful root checks include:

```bash
npm run backend:verify
npm run backend:typecheck
npm run algorithm:test
npm run auth:verify:production
```

See [`docs/INDEX.md`](docs/INDEX.md) for the current authoritative documents.
