# Xiaomi HyperOS boundary

An independent Xiaomi application has not been implemented. The generic Android
Capacitor project lives at `../android-generic`; it is not represented as a completed
Xiaomi client. No Xiaomi push, health integration or vendor release signing exists here.

`npm run doctor` reports JDK/Android SDK availability. `npm run build` intentionally
exits with code 2 until this platform owns a real Gradle application, source, resources
and tests. No placeholder APK is produced.

Track feature implementation against `../../contracts/feature-specs/platform-matrix.json`.
This platform may implement its own UI and business logic while sharing the API,
data model, event semantics and brand contracts.
