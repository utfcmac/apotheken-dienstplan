package de.apothekendienstplan.app.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val Light = lightColorScheme(
    primary = Color(0xFF0B6E54), onPrimary = Color.White,
    primaryContainer = Color(0xFFCFE9DD), onPrimaryContainer = Color(0xFF07443A),
    secondaryContainer = Color(0xFFDCEBE5), onSecondaryContainer = Color(0xFF10241F),
    background = Color(0xFFF0F5F3), onBackground = Color(0xFF10241F),
    surface = Color(0xFFF0F5F3), onSurface = Color(0xFF10241F), onSurfaceVariant = Color(0xFF3F564F),
    surfaceContainerLow = Color.White, surfaceContainer = Color.White, surfaceContainerHigh = Color.White,
    outline = Color(0xFF7FA598), outlineVariant = Color(0xFFC4D5CE),
    error = Color(0xFFAF431F), errorContainer = Color(0xFFF6E2DA), onErrorContainer = Color(0xFF6E2609),
)
private val Dark = darkColorScheme(
    primary = Color(0xFF3FB68F), onPrimary = Color(0xFF04201A),
    primaryContainer = Color(0xFF1B4A3D), onPrimaryContainer = Color(0xFFD3EBE2),
    secondaryContainer = Color(0xFF193931), onSecondaryContainer = Color(0xFFD8EAE3),
    background = Color(0xFF0C1F1A), onBackground = Color(0xFFD8EAE3),
    surface = Color(0xFF0C1F1A), onSurface = Color(0xFFD8EAE3), onSurfaceVariant = Color(0xFFA0BFB4),
    surfaceContainerLow = Color(0xFF15312A), surfaceContainer = Color(0xFF15312A), surfaceContainerHigh = Color(0xFF193931),
    outline = Color(0xFF7FBFA8), outlineVariant = Color(0xFF315449),
    error = Color(0xFFE59A7A), errorContainer = Color(0xFF4A2414), onErrorContainer = Color(0xFFF6E2DA),
)

/** Farben wie in der Web-Version. */
@Composable
fun DienstplanTheme(dark: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (dark) Dark else Light,
        shapes = Shapes(small = RoundedCornerShape(8.dp), medium = RoundedCornerShape(12.dp), large = RoundedCornerShape(16.dp)),
        content = content,
    )
}
