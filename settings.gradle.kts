pluginManagement {
  repositories {
    google {
      content {
        includeGroupByRegex("com\\.android.*")
        includeGroupByRegex("com\\.google.*")
        includeGroupByRegex("androidx.*")
        excludeGroupByRegex("com\\.google\\.devtools\\.ksp.*")
      }
    }
    mavenCentral()
    gradlePluginPortal()
  }
}

plugins { id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0" }

dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories {
    google()
    mavenCentral()
  }
}

rootProject.name = "Akbar Media"

include(":app")

// Include :composeApp automatically on macOS (Xcode / iOS GitHub Actions) or when -PenableKmp=true is specified
val isMacOs = System.getProperty("os.name")?.lowercase()?.contains("mac") == true
val enableKmp = providers.gradleProperty("enableKmp").orNull == "true" ||
    System.getenv("ENABLE_KMP") == "true" || isMacOs
if (enableKmp) {
  include(":composeApp")
}

