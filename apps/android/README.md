# Android

The existing Capacitor project here remains the default Android application
(`health.nava.mobile`), packaging the approved Web UI. `native/` is a separate
Kotlin/Compose candidate with its own sources, tests and Gradle build. It does
not replace the production client and is not represented as feature-complete.

From the repository root:

```sh
npm --workspace @nava/android run prepare:native
npm --workspace @nava/android run build
npm --workspace @nava/android run native:build
npm --workspace @nava/android run native:test
npm --workspace @nava/android run native:visual
```

The first two commands build Capacitor; the last three target the candidate.
See [native/README.md](native/README.md) for implemented scope and gaps.
