import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Public Supabase configuration only. No model keys or service-role credentials.
val publicConfig = Properties().apply {
    rootProject.file("../../web-mobile/.env.native").inputStream().use(::load)
}
val backendUrl = publicConfig.getProperty("VITE_SUPABASE_URL").trim().trim('"')
val publicKey = publicConfig.getProperty("VITE_SUPABASE_PUBLISHABLE_KEY").trim().trim('"')
require(backendUrl == "https://wxteapvwagvhhtrjrbim.supabase.co") { "Unexpected NAVA backend" }
require(publicKey.startsWith("sb_publishable_")) { "A public publishable key is required" }

android {
    namespace = "health.nava.android"
    compileSdk = 35
    defaultConfig {
        applicationId = "health.nava.android.preview"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "SUPABASE_URL", "\"$backendUrl\"")
        buildConfigField("String", "SUPABASE_PUBLIC_KEY", "\"$publicKey\"")
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    // The candidate is deliberately separate from the existing production Capacitor package.
    buildTypes { release { isMinifyEnabled = false } }
}
dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation(platform("androidx.compose:compose-bom:2024.12.01"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
