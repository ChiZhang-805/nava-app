Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$appRoot = Join-Path $root "apps\ios\App\App"
$requiredFiles = @(
  "apps\ios\App\App.xcodeproj\project.pbxproj",
  "apps\ios\App\App\App.entitlements",
  "apps\ios\App\App\Assets.xcassets\AppIcon.appiconset\AppIcon-512@2x.png",
  "apps\ios\App\App\Assets.xcassets\Splash.imageset\splash-2732x2732.png",
  "apps\ios\App\App\Base.lproj\Main.storyboard",
  "apps\ios\App\App\en.lproj\InfoPlist.strings",
  "apps\ios\App\App\Info.plist",
  "apps\ios\App\App\NavaBridgeViewController.swift",
  "apps\ios\App\App\zh-Hans.lproj\InfoPlist.strings",
  "apps\ios\bridges\NavaHealthPlugin.swift",
  "apps\ios\bridges\NavaHealthBackgroundObserver.swift",
  "apps\ios\bridges\NavaSecureStoragePlugin.swift",
  "apps\ios\bridges\NavaSpeechPlugin.swift",
  "apps\ios\bridges\NavaWatchBridgePlugin.swift",
  "apps\watchos\Assets.xcassets\AppIcon.appiconset\AppIcon-1024.png",
  "apps\watchos\Assets.xcassets\AppIcon.appiconset\Contents.json",
  "apps\watchos\en.lproj\Localizable.strings",
  "apps\watchos\NavaWatchApp.swift",
  "apps\watchos\WatchHomeView.swift",
  "apps\watchos\WatchSessionManager.swift",
  "apps\watchos\zh-Hans.lproj\Localizable.strings"
)

foreach ($relativePath in $requiredFiles) {
  $path = Join-Path $root $relativePath
  if (!(Test-Path -LiteralPath $path)) { throw "Missing iOS project file: $relativePath" }
}

function Get-PngDimensions {
  param([string]$Path)
  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $signature = [byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
  if ($bytes.Length -lt 24) { throw "Invalid PNG file: $Path" }
  for ($index = 0; $index -lt $signature.Length; $index += 1) {
    if ($bytes[$index] -ne $signature[$index]) { throw "Invalid PNG signature: $Path" }
  }
  $width = ([uint32]$bytes[16] -shl 24) -bor ([uint32]$bytes[17] -shl 16) -bor ([uint32]$bytes[18] -shl 8) -bor [uint32]$bytes[19]
  $height = ([uint32]$bytes[20] -shl 24) -bor ([uint32]$bytes[21] -shl 16) -bor ([uint32]$bytes[22] -shl 8) -bor [uint32]$bytes[23]
  return @{ Width = $width; Height = $height }
}

foreach ($asset in @(
  @{ Path = "apps\ios\App\App\Assets.xcassets\AppIcon.appiconset\AppIcon-512@2x.png"; Size = 1024 },
  @{ Path = "apps\ios\App\App\Assets.xcassets\Splash.imageset\splash-2732x2732.png"; Size = 2732 },
  @{ Path = "apps\watchos\Assets.xcassets\AppIcon.appiconset\AppIcon-1024.png"; Size = 1024 }
)) {
  $dimensions = Get-PngDimensions -Path (Join-Path $root $asset.Path)
  if ($dimensions.Width -ne $asset.Size -or $dimensions.Height -ne $asset.Size) {
    throw "Unexpected iOS asset dimensions for $($asset.Path): $($dimensions.Width)x$($dimensions.Height)"
  }
}

function Get-PlistValueNode {
  param([xml]$Document, [string]$Key)
  $dict = $Document.SelectSingleNode("/plist/dict")
  if (!$dict) { throw "Invalid plist: missing root dict." }
  $children = @($dict.ChildNodes)
  for ($index = 0; $index -lt $children.Count - 1; $index += 1) {
    if ($children[$index].Name -eq "key" -and $children[$index].InnerText -eq $Key) {
      return $children[$index + 1]
    }
  }
  return $null
}

[xml]$info = Get-Content -LiteralPath (Join-Path $appRoot "Info.plist") -Raw -Encoding UTF8
foreach ($privacyKey in @("NSHealthShareUsageDescription", "NSHealthUpdateUsageDescription", "NSMotionUsageDescription", "NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription", "NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "NSPhotoLibraryAddUsageDescription")) {
  $value = Get-PlistValueNode -Document $info -Key $privacyKey
  if (!$value -or !$value.InnerText.Trim()) { throw "Missing iOS privacy description: $privacyKey" }
}
$orientations = Get-PlistValueNode -Document $info -Key "UISupportedInterfaceOrientations"
$orientationValues = @($orientations.ChildNodes | Where-Object { $_.Name -eq "string" } | ForEach-Object { $_.InnerText })
if ($orientationValues.Count -ne 1 -or $orientationValues[0] -ne "UIInterfaceOrientationPortrait") {
  throw "The iPhone target must support portrait orientation only."
}

[xml]$entitlements = Get-Content -LiteralPath (Join-Path $appRoot "App.entitlements") -Raw -Encoding UTF8
$healthEntitlement = Get-PlistValueNode -Document $entitlements -Key "com.apple.developer.healthkit"
if (!$healthEntitlement -or $healthEntitlement.Name -ne "true") { throw "HealthKit entitlement is missing." }
$backgroundHealthEntitlement = Get-PlistValueNode -Document $entitlements -Key "com.apple.developer.healthkit.background-delivery"
if (!$backgroundHealthEntitlement -or $backgroundHealthEntitlement.Name -ne "true") { throw "HealthKit background delivery entitlement is missing." }
$pushEnvironment = Get-PlistValueNode -Document $entitlements -Key "aps-environment"
if (!$pushEnvironment -or @("development", "production") -notcontains $pushEnvironment.InnerText) {
  throw "APNs entitlement is missing or invalid."
}

[xml]$storyboard = Get-Content -LiteralPath (Join-Path $appRoot "Base.lproj\Main.storyboard") -Raw -Encoding UTF8
if (!$storyboard.SelectSingleNode("//viewController[@customClass='NavaBridgeViewController']")) {
  throw "Main.storyboard does not use NavaBridgeViewController."
}

$bridge = Get-Content -LiteralPath (Join-Path $appRoot "NavaBridgeViewController.swift") -Raw -Encoding UTF8
foreach ($plugin in @("NavaHealthPlugin", "NavaSecureStoragePlugin", "NavaSpeechPlugin", "NavaWatchBridgePlugin", "NavaWakeLockPlugin")) {
  if (!$bridge.Contains("registerPluginInstance($plugin())")) { throw "Bridge does not register $plugin." }
}
foreach ($expected in @("isIdleTimerDisabled = true", "willResignActiveNotification", "leases.removeAll()", "isIdleTimerDisabled = false", "applicationState == .active")) {
  if (!$bridge.Contains($expected)) { throw "Native wake-lock safety contract is missing: $expected" }
}

$appDelegate = Get-Content -LiteralPath (Join-Path $appRoot "AppDelegate.swift") -Raw -Encoding UTF8
if (!$appDelegate.Contains("NavaHealthBackgroundObserver.shared.start()")) {
  throw "AppDelegate must register HealthKit observer queries during app launch."
}
foreach ($expected in @("didRegisterForRemoteNotificationsWithDeviceToken", "didFailToRegisterForRemoteNotificationsWithError", ".capacitorDidRegisterForRemoteNotifications", ".capacitorDidFailToRegisterForRemoteNotifications")) {
  if (!$appDelegate.Contains($expected)) { throw "AppDelegate is missing APNs registration bridge: $expected" }
}

$healthPlugin = Get-Content -LiteralPath (Join-Path $root "apps\ios\bridges\NavaHealthPlugin.swift") -Raw -Encoding UTF8
foreach ($expected in @("getAuthorizationStatus", "getRequestStatusForAuthorization", "startBackgroundDelivery", "readPendingBackgroundUpdate", "acknowledgePendingBackgroundUpdate", "healthDataChanged")) {
  if (!$healthPlugin.Contains($expected)) { throw "Health plugin is missing: $expected" }
}

$healthObserver = Get-Content -LiteralPath (Join-Path $root "apps\ios\bridges\NavaHealthBackgroundObserver.swift") -Raw -Encoding UTF8
foreach ($expected in @("HKObserverQuery", "enableBackgroundDelivery", "finish()", "recordPendingChange")) {
  if (!$healthObserver.Contains($expected)) { throw "Health background observer is missing: $expected" }
}

$secureStorage = Get-Content -LiteralPath (Join-Path $root "apps\ios\bridges\NavaSecureStoragePlugin.swift") -Raw -Encoding UTF8
foreach ($expected in @("kSecClassGenericPassword", "kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly", "SecItemCopyMatching", "SecItemUpdate")) {
  if (!$secureStorage.Contains($expected)) { throw "Secure storage plugin is missing: $expected" }
}

$project = Get-Content -LiteralPath (Join-Path $root "apps\ios\App\App.xcodeproj\project.pbxproj") -Raw -Encoding UTF8
foreach ($expected in @(
  "NavaHealthPlugin.swift in Sources",
  "NavaHealthBackgroundObserver.swift in Sources",
  "NavaSecureStoragePlugin.swift in Sources",
  "NavaSpeechPlugin.swift in Sources",
  "NavaWatchBridgePlugin.swift in Sources",
  "NavaWatchApp.swift in Sources",
  "WatchHomeView.swift in Sources",
  "WatchSessionManager.swift in Sources",
  "NAVA Watch.app in Embed Watch Content",
  'productType = "com.apple.product-type.application";',
  'PRODUCT_BUNDLE_IDENTIFIER = "$(NAVA_APP_BUNDLE_ID).watchkitapp";',
  "INFOPLIST_FILE = ../../watchos/Info.plist;",
  "NavaBridgeViewController.swift in Sources",
  "CODE_SIGN_ENTITLEMENTS = App/App.entitlements;",
  "TARGETED_DEVICE_FAMILY = 1;"
)) {
  if (!$project.Contains($expected)) { throw "Xcode project is missing: $expected" }
}
if ($project.Contains('productType = "com.apple.product-type.application.watchapp2";')) {
  throw "The single-target Watch app cannot use the legacy WatchKit wrapper product type."
}

foreach ($relativeSource in @("..\..\bridges\NavaHealthPlugin.swift", "..\..\bridges\NavaHealthBackgroundObserver.swift", "..\..\bridges\NavaSecureStoragePlugin.swift", "..\..\bridges\NavaSpeechPlugin.swift", "..\..\bridges\NavaWatchBridgePlugin.swift")) {
  if (!(Test-Path -LiteralPath (Join-Path $appRoot $relativeSource))) { throw "Broken Xcode source reference: $relativeSource" }
}

$xcodeProjectRoot = Join-Path $root "apps\ios\App"
$podfile = Get-Content -LiteralPath (Join-Path $xcodeProjectRoot "Podfile") -Raw -Encoding UTF8
if (!$podfile.Contains("CapacitorLocalNotifications")) { throw "iOS Podfile is missing CapacitorLocalNotifications." }
if (!$podfile.Contains("CapacitorPushNotifications")) { throw "iOS Podfile is missing CapacitorPushNotifications." }
if (!$podfile.Contains("CapacitorCamera")) { throw "iOS Podfile is missing CapacitorCamera." }
$notificationService = Get-Content -LiteralPath (Join-Path $root "apps\web-mobile\src\services\notifications.ts") -Raw -Encoding UTF8
foreach ($expected in @("replaceNotificationSchedules(LocalNotifications, notifications)", "localNotificationReceived", "localNotificationActionPerformed")) {
  if (!$notificationService.Contains($expected)) { throw "Notification service is missing: $expected" }
}
$scheduleAdapter = Get-Content -LiteralPath (Join-Path $root "apps\web-mobile\src\services\notificationSchedule.ts") -Raw -Encoding UTF8
foreach ($expected in @("await adapter.cancel", "await adapter.schedule", "notifications.map(({ id }) => ({ id }))")) {
  if (!$scheduleAdapter.Contains($expected)) { throw "Notification schedule adapter is missing: $expected" }
}
foreach ($relativeSource in @("..\..\apps\watchos\NavaWatchApp.swift", "..\..\apps\watchos\WatchHomeView.swift", "..\..\apps\watchos\WatchSessionManager.swift", "..\..\apps\watchos\Assets.xcassets")) {
  if (!(Test-Path -LiteralPath (Join-Path $xcodeProjectRoot $relativeSource))) { throw "Broken Watch target source reference: $relativeSource" }
}

$watchManager = Get-Content -LiteralPath (Join-Path $root "apps\watchos\WatchSessionManager.swift") -Raw -Encoding UTF8
foreach ($expected in @("import Combine", "transferUserInfo", "actionId")) {
  if (!$watchManager.Contains($expected)) { throw "Watch session manager is missing: $expected" }
}
$watchBridge = Get-Content -LiteralPath (Join-Path $root "apps\ios\bridges\NavaWatchBridgePlugin.swift") -Raw -Encoding UTF8
foreach ($expected in @("didReceiveMessage message", "replyHandler", "didReceiveUserInfo", "drainPendingActions", "acknowledgePendingActions", "completeFileProtectionUntilFirstUserAuthentication")) {
  if (!$watchBridge.Contains($expected)) { throw "iPhone Watch bridge is missing: $expected" }
}

Write-Host "iOS project contract verified: iPhone portrait, HealthKit, APNs registration, motion, speech input, native plugins, durable Watch actions, and an embedded watchOS target."
