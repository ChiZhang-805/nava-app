# Huawei HarmonyOS boundary

This directory is reserved for an independent ArkTS/ArkUI application. No UIAbility,
hvigor project, signing configuration or functional Huawei client exists yet.
It is not a Capacitor Android alias and cannot currently produce a HAP.

`npm run doctor` reports local tool availability. `npm run build` intentionally exits
with code 2 until the real application and DevEco/HarmonyOS SDK are installed.
It does not create an empty application or claim a successful build.

Implement this platform's own source, resources and tests here. Use
`../../contracts/feature-specs/platform-matrix.json` to track parity and the API,
data and event contracts under `../../contracts` as the integration boundary.
