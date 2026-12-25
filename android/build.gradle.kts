buildscript {
    // Das Android-Plugin bringt Kotlin selbst mit; hier steht, welche Version.
    dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:${libs.versions.kotlin.get()}") }
}
plugins {
    alias(libs.plugins.android) apply false
    alias(libs.plugins.compose) apply false
    alias(libs.plugins.serialization) apply false
}
