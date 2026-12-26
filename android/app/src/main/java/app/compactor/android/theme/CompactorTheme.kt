package app.compactor.android.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object CompactorColors {
    val Background = Color(0xFF151615)
    val Surface = Color(0xFF1B1C1B)
    val SurfaceElevated = Color(0xFF232523)
    val Border = Color(0xFF2E312E)
    val Primary = Color(0xFFECECED)
    val OnPrimary = Color(0xFF151615)
    val Accent = Color(0xFF2CE583)
    val Danger = Color(0xFFFF4D2E)
    val Muted = Color(0xFF9CA3AF)
    val Text = Color(0xFFECECED)
}

private val CompactorDarkColorScheme = darkColorScheme(
    primary = CompactorColors.Primary,
    onPrimary = CompactorColors.OnPrimary,
    secondary = CompactorColors.Accent,
    onSecondary = Color(0xFF0A1F14),
    background = CompactorColors.Background,
    onBackground = CompactorColors.Text,
    surface = CompactorColors.Surface,
    onSurface = CompactorColors.Text,
    surfaceVariant = CompactorColors.SurfaceElevated,
    onSurfaceVariant = CompactorColors.Muted,
    outline = CompactorColors.Border,
    error = CompactorColors.Danger,
    onError = Color.White,
)

private val CompactorTypography = Typography(
    headlineSmall = TextStyle(
        fontSize = 22.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = (-0.3).sp,
        color = CompactorColors.Text,
    ),
    titleMedium = TextStyle(
        fontSize = 16.sp,
        fontWeight = FontWeight.SemiBold,
        color = CompactorColors.Text,
    ),
    bodyMedium = TextStyle(
        fontSize = 14.sp,
        lineHeight = 20.sp,
        color = CompactorColors.Text,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontSize = 11.sp,
        fontWeight = FontWeight.Medium,
        letterSpacing = 0.6.sp,
        color = CompactorColors.Muted,
    ),
)

@Composable
fun CompactorTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = CompactorDarkColorScheme,
        typography = CompactorTypography,
        content = content,
    )
}
