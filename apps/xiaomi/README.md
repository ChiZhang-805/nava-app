# Xiaomi native candidate

Independent Android/Kotlin/Compose application for Xiaomi phones. Own Gradle
project, runtime sources, resources and tests; ID `health.nava.xiaomi.preview`.
It imports no `apps/android` UI and does not load Web at runtime. Its initial
code was derived from this repository's Android native candidate and is now
owned separately under the shared data/brand contracts.

Implemented: email/password authentication with account-status/profile checks,
memory-only rotating session, owner-scoped journal pagination, basic six-category
manual forms, review and RPC save, record details, five-entry navigation and
settings/reload/sign-out. This is a functional candidate, not complete parity.

No Xiaomi account/push/health/wearable service, vendor console, release signing
or store acceptance is configured. Standard Android APIs handle HTTP, insets
and settings. AI/voice/photos, OTP/phone/social auth, onboarding/profile editing,
record edit/delete, advanced optional journal fields, reports/growth rendering,
notifications and final visual/motion parity remain incomplete. All limitations
of [the Android candidate](../android/native/README.md) also apply here.

## Build and test

JDK 17 / Gradle 8.11.1 / AGP 8.7.2 / Kotlin 2.0.21 / Compose BOM 2024.12.01 /
SDK 35 compile/target / API 26 minimum. This conservative baseline is not yet
certified against current Xiaomi Store or HyperOS device requirements.
Public backend config comes from `apps/web-mobile/.env.native`.

```sh
npm --workspace @nava/xiaomi run build
npm --workspace @nava/xiaomi run test
npm --workspace @nava/xiaomi run visual
node tools/verify-native-assets.mjs
```

Missing SDK/JDK exits 2 with instructions and no APK. On 2026-11-27 actual Xiaomi
API/record/geometry sources compiled with portable OpenJDK 17.0.2/Kotlin 2.0.21
and **16 JUnit tests passed**, including session refresh/failure boundaries.
Full Android compile, Compose screenshots,
physical Xiaomi compatibility and permissions remain unverified. Evidence:
`NAVA-App/Build/TestRuns/native-jvm/evidence.json` and per-platform logs.
The Android candidate README documents the repeatable SDK-free
`tools/verify-native-jvm.mjs` command and pinned compiler/test dependencies.

The approved glacier palette, NAVA artwork, cards and circular navigation are
inherited. `brand-resources.json` records byte-copy and converted-vector hashes.
No dynamic Material palette or imported third-party redesign. Native corner
smoothing, fields, dialogs, typography and motion still need visual acceptance.

## Sources consulted on 2026-11-27

No third-party code imported; official documents guide API usage only.

| Source | Version / license | Borrowing |
| --- | --- | --- |
| [Xiaomi app development](https://dev.mi.com/xiaomihyperos/app-develop) | Current official portal, proprietary documentation | Phone app boundary, no Quick App/IoT claims |
| [Xiaomi compatibility guide](https://dev.mi.com/docs/appsmarket/technical_docs/adaptation_FAQ/) | Legacy MIUI official guide, proprietary docs | Standard APIs, network denial, settings-launch failure; current HyperOS still needs device checks |
| [Android 16 adaptation](https://dev.mi.com/distribute/doc/details?pId=2035) | Official Android 16/HyperOS guidance | Window/device acceptance checklist, no API 36 certification asserted |
| [Compose architecture](https://developer.android.com/develop/ui/compose/architecture) | Current guide, CC BY 4.0 / code Apache 2.0 | Lifecycle state/events |
| [android/compose-samples](https://github.com/android/compose-samples) | `main` read on date above, Apache 2.0 | Test/architecture patterns, zero copied code |
