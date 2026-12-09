package com.mparmol.removedsteamgames.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.mparmol.removedsteamgames.datos.Tipos

/**
 * Paleta oscura al estilo de la tienda de Steam. Es la misma que usa la app de
 * escritorio, para que un estado tenga el mismo color en los dos sitios.
 *
 * Siempre oscura, tambien con el sistema en claro: las cabeceras de Steam estan
 * pensadas para fondo oscuro y sobre blanco la lista se veia como un collage.
 */
object Paleta {
    val fondo = Color(0xFF0F1923)
    val superficie = Color(0xFF16202D)
    val elevada = Color(0xFF1E2A38)
    val texto = Color(0xFFE6EDF3)
    val texto2 = Color(0xFF8FA3B8)
    val acento = Color(0xFF66C0F4)
    val urgente = Color(0xFFFF6B6B)
}

/** Color de cada estado: franja de la tarjeta, pastilla y marcador sin imagen. */
fun colorDe(estado: String): Color = when (estado) {
    Tipos.GRATIS -> Color(0xFF4CC764)
    Tipos.ANUNCIADA -> Color(0xFFF5A623)
    Tipos.GRATIS_PROXIMO -> Color(0xFF2EC4B6)
    Tipos.FINDE -> Color(0xFF5B9BFF)
    Tipos.NO_COMPRABLE -> Color(0xFFE5484D)
    Tipos.RETIRADO -> Color(0xFF8B95A1)
    Tipos.REGIONAL -> Color(0xFFA78BFA)
    Tipos.YA_PASO -> Color(0xFF6B7684)
    else -> Paleta.acento
}

@Composable
fun Tema(contenido: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Paleta.acento,
            onPrimary = Paleta.fondo,
            primaryContainer = Color(0xFF1A4E6E),
            onPrimaryContainer = Paleta.texto,
            secondaryContainer = Color(0xFF2A475E),
            onSecondaryContainer = Paleta.texto,
            background = Paleta.fondo,
            onBackground = Paleta.texto,
            surface = Paleta.fondo,
            onSurface = Paleta.texto,
            surfaceVariant = Paleta.elevada,
            onSurfaceVariant = Paleta.texto2,
            surfaceContainer = Paleta.superficie,
            surfaceContainerLow = Paleta.superficie,
            surfaceContainerHigh = Paleta.elevada,
            surfaceContainerHighest = Paleta.elevada,
            outline = Color(0xFF3A4B5C),
            outlineVariant = Color(0xFF26344A),
            error = Paleta.urgente,
        ),
        content = contenido,
    )
}
