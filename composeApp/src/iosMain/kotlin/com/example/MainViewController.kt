package com.example

import androidx.compose.ui.window.ComposeUIViewController
import com.example.ui.navigation.AkbarMediaKmpRoot
import platform.UIKit.UIViewController

/**
 * Entry point called from Swift (`ContentView.swift`) inside `iosApp` Xcode project.
 */
fun MainViewController(): UIViewController = ComposeUIViewController {
    AkbarMediaKmpRoot()
}
