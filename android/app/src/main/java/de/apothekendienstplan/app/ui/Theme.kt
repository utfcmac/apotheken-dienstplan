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

/** Markenrot: nur im Zeichen. Im Inhalt steht Rot allein fuer Fehler. */
val Brand = Color(0xFFC4122F)
private val Bar = Color(0xFF25272D)
private val BarDark = Color(0xFF0E0F11)

/** Kopfzeile in Anthrazit wie die Navigation im Browser. */
@Composable
fun barColor() = if (MaterialTheme.colorScheme.background == Dark.background) BarDark else Bar

private val Light = lightColorScheme(
    primary = Color(0xFF2B2D33), onPrimary = Color.White,
    primaryContainer = Color(0xFFE6E7EA), onPrimaryContainer = Color(0xFF1C1D20),
    secondary = Color(0xFF56585F), onSecondary = Color.White,
    secondaryContainer = Color(0xFFE6E7EA), onSecondaryContainer = Color(0xFF1C1D20),
    tertiary = Color(0xFF237249), onTertiary = Color.White,
    tertiaryContainer = Color(0xFFDDEFE4), onTertiaryContainer = Color(0xFF12452B),
    background = Color(0xFFF5F5F6), onBackground = Color(0xFF1C1D20),
    surface = Color(0xFFF5F5F6), onSurface = Color(0xFF1C1D20), onSurfaceVariant = Color(0xFF56585F),
    surfaceVariant = Color(0xFFECECEF),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color.White, surfaceContainer = Color.White, surfaceContainerHigh = Color.White, surfaceContainerHighest = Color(0xFFECECEF),
    outline = Color(0xFF8B8E97), outlineVariant = Color(0xFFDCDDE1),
    error = Color(0xFFC22121), onError = Color.White, errorContainer = Color(0xFFFBE3E1), onErrorContainer = Color(0xFF7A1212),
)
private val Dark = darkColorScheme(
    primary = Color(0xFFE4E5E9), onPrimary = Color(0xFF1C1D20),
    primaryContainer = Color(0xFF33363D), onPrimaryContainer = Color(0xFFE9EAED),
    secondary = Color(0xFFB4B7BF), onSecondary = Color(0xFF1C1D20),
    secondaryContainer = Color(0xFF3D4048), onSecondaryContainer = Color(0xFFE9EAED),
    tertiary = Color(0xFF6FCF9B), onTertiary = Color(0xFF06301A),
    tertiaryContainer = Color(0xFF1D4A32), onTertiaryContainer = Color(0xFFD3F2E0),
    background = Color(0xFF141518), onBackground = Color(0xFFE9EAED),
    surface = Color(0xFF141518), onSurface = Color(0xFFE9EAED), onSurfaceVariant = Color(0xFFB4B7BF),
    surfaceVariant = Color(0xFF282A30),
    surfaceContainerLowest = Color(0xFF141518), surfaceContainerLow = Color(0xFF1E2024), surfaceContainer = Color(0xFF1E2024), surfaceContainerHigh = Color(0xFF282A30), surfaceContainerHighest = Color(0xFF33363D),
    outline = Color(0xFFA5A8B1), outlineVariant = Color(0xFF3D4048),
    error = Color(0xFFFF7A72), onError = Color(0xFF3B0606), errorContainer = Color(0xFF561A18), onErrorContainer = Color(0xFFFFDAD6),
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
