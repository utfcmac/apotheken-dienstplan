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

// Rot ist die Marke und steht nie fuer einen Fehler: Fehler sind orange, Erledigtes ist gruen (tertiary).
private val Light = lightColorScheme(
    primary = Color(0xFFC4122F), onPrimary = Color.White,
    primaryContainer = Color(0xFFFBDFE1), onPrimaryContainer = Color(0xFF7A0C1F),
    secondary = Color(0xFF7A0C1F), onSecondary = Color.White,
    secondaryContainer = Color(0xFFFBDFE1), onSecondaryContainer = Color(0xFF7A0C1F),
    tertiary = Color(0xFF237249), onTertiary = Color.White,
    tertiaryContainer = Color(0xFFDDEFE4), onTertiaryContainer = Color(0xFF12452B),
    background = Color(0xFFF8F4F3), onBackground = Color(0xFF241719),
    surface = Color(0xFFF8F4F3), onSurface = Color(0xFF241719), onSurfaceVariant = Color(0xFF5C494B),
    surfaceVariant = Color(0xFFF1E9E8),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color.White, surfaceContainerHigh = Color.White, surfaceContainerHighest = Color(0xFFF1E9E8),
    outline = Color(0xFFA98A8A), outlineVariant = Color(0xFFE0D2D0),
    error = Color(0xFFA84A00), onError = Color.White, errorContainer = Color(0xFFFBE6D3), onErrorContainer = Color(0xFF6B2F00),
)
private val Dark = darkColorScheme(
    primary = Color(0xFFFF7381), onPrimary = Color(0xFF33040C),
    primaryContainer = Color(0xFF5E1522), onPrimaryContainer = Color(0xFFFFDADD),
    secondary = Color(0xFFF0B9BD), onSecondary = Color(0xFF33040C),
    secondaryContainer = Color(0xFF5E1522), onSecondaryContainer = Color(0xFFFFDADD),
    tertiary = Color(0xFF6FCF9B), onTertiary = Color(0xFF06301A),
    tertiaryContainer = Color(0xFF1D4A32), onTertiaryContainer = Color(0xFFD3F2E0),
    background = Color(0xFF1B1213), onBackground = Color(0xFFF0E3E2),
    surface = Color(0xFF1B1213), onSurface = Color(0xFFF0E3E2), onSurfaceVariant = Color(0xFFCDB4B4),
    surfaceVariant = Color(0xFF322225),
    surfaceContainerLowest = Color(0xFF1B1213), surfaceContainerLow = Color(0xFF281B1D), surfaceContainer = Color(0xFF281B1D), surfaceContainerHigh = Color(0xFF322225), surfaceContainerHighest = Color(0xFF3D282B),
    outline = Color(0xFFCF9DA0), outlineVariant = Color(0xFF553D40),
    error = Color(0xFFF0954A), onError = Color(0xFF3A1900), errorContainer = Color(0xFF4F2A0C), onErrorContainer = Color(0xFFFBE6D3),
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
