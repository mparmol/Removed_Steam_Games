package com.mparmol.removedsteamgames.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.SportsEsports
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.mparmol.removedsteamgames.datos.Evento
import com.mparmol.removedsteamgames.datos.Tipos

/** Proporcion de las cabeceras de Steam (460x215). */
const val PROPORCION_CABECERA = 460f / 215f

/**
 * Cabecera del juego sobre un marcador del color del estado. Si la imagen no carga
 * (retirado con ficha nueva: no queda imagen en ningun sitio) se queda el marcador,
 * que sigue diciendo de un vistazo en que estado esta.
 */
@Composable
fun Cabecera(ev: Evento, estado: String, modifier: Modifier = Modifier) {
    val color = colorDe(estado)
    Box(
        modifier.background(
            Brush.linearGradient(listOf(color.copy(alpha = 0.55f), Paleta.elevada)),
        ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.Outlined.SportsEsports, null, tint = Paleta.texto.copy(alpha = 0.35f))
        ev.urlImagen?.let { url ->
            AsyncImage(
                model = ImageRequest.Builder(LocalContext.current).data(url).crossfade(true).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

@Composable
fun Pastilla(estado: String) {
    val color = colorDe(estado)
    Row(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(color.copy(alpha = 0.18f))
            .padding(horizontal = 8.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(5.dp))
        Text(Tipos.etiqueta(estado), style = MaterialTheme.typography.labelSmall, color = color, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun Insignia(texto: String, color: Color, icono: ImageVector? = null) {
    Row(
        Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(color.copy(alpha = 0.16f))
            .padding(horizontal = 6.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icono != null) {
            Icon(icono, null, tint = color, modifier = Modifier.size(12.dp))
            Spacer(Modifier.width(3.dp))
        }
        Text(texto, style = MaterialTheme.typography.labelSmall, color = color)
    }
}

/** "Se retira en 2 d" / "Gratis 5 h más". Rojo con menos de 72 h. */
@Composable
fun CuentaAtras(ev: Evento, estado: String) {
    val falta = Fechas.falta(ev.vence) ?: return
    if (estado == Tipos.YA_PASO) return
    val texto = when (ev.tipo) {
        Tipos.ANUNCIADA -> "Se retira en ${Fechas.texto(falta)}"
        else -> "Gratis ${Fechas.texto(falta)} más"
    }
    Insignia(texto, if (Fechas.apremia(falta)) Paleta.urgente else Paleta.texto2, Icons.Filled.Schedule)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Insignias(ev: Evento, estado: String, lotengo: Boolean, lodeseo: Boolean, nuevo: Boolean) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (nuevo) Insignia("Nuevo", Paleta.acento)
        CuentaAtras(ev, estado)
        if (lotengo) Insignia("La tienes", Color(0xFF8BC34A), Icons.Filled.CheckCircle)
        else if (lodeseo) Insignia("Deseado", Paleta.acento, Icons.Filled.Favorite)
        if (ev.limitado == true) Insignia("Funciones limitadas", Color(0xFFB0A5FF), Icons.Outlined.Info)
    }
}

/** Precio, valoracion y tipo de contenido en una sola linea. */
fun lineaDatos(ev: Evento): String = listOfNotNull(
    ev.precio,
    ev.valoracion,
    Tipos.etiquetaContenido(ev.app_type).takeIf { ev.app_type != "game" },
).joinToString(" · ")

@Composable
fun Tarjeta(
    ev: Evento,
    estado: String,
    lotengo: Boolean,
    lodeseo: Boolean,
    nuevo: Boolean,
    alPulsar: () -> Unit,
    alMarcar: (Boolean) -> Unit,
) {
    val color = colorDe(estado)
    Surface(
        color = Paleta.superficie,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp)
            // lo que ya tienes deja de ser urgente: se queda, pero en segundo plano
            .alpha(if (lotengo) 0.55f else 1f)
            .clickable(onClick = alPulsar),
    ) {
        Row(Modifier.height(IntrinsicSize.Min)) {
            Box(Modifier.width(4.dp).fillMaxHeight().background(color))
            Cabecera(
                ev, estado,
                Modifier
                    .padding(start = 10.dp, top = 10.dp, bottom = 10.dp)
                    .width(116.dp)
                    .aspectRatio(PROPORCION_CABECERA)
                    .clip(RoundedCornerShape(6.dp))
                    .align(Alignment.Top),
            )
            Column(
                Modifier.weight(1f).padding(start = 10.dp, top = 8.dp, bottom = 8.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Pastilla(estado)
                    Spacer(Modifier.weight(1f))
                    Text(Fechas.relativa(ev.detectado), style = MaterialTheme.typography.labelSmall, color = Paleta.texto2)
                }
                Text(
                    ev.titulo,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                lineaDatos(ev).takeIf { it.isNotEmpty() }?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = Paleta.texto2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Insignias(ev, estado, lotengo, lodeseo, nuevo)
            }
            // Steam no reporta bien los free-to-play sin jugar: corregirlo tiene que
            // costar un toque desde la lista, no abrir una ficha.
            IconButton(onClick = { alMarcar(!lotengo) }, Modifier.align(Alignment.CenterVertically)) {
                Icon(
                    if (lotengo) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                    contentDescription = if (lotengo) "La tienes" else "Marcar como tuyo",
                    tint = if (lotengo) Color(0xFF8BC34A) else Paleta.texto2.copy(alpha = 0.6f),
                )
            }
        }
    }
}

@Composable
fun CabeceraSeccion(estado: String, cuantos: Int, plegada: Boolean, alPulsar: () -> Unit) {
    val color = colorDe(estado)
    Row(
        Modifier
            .fillMaxWidth()
            .background(Paleta.fondo)
            .clickable(onClick = alPulsar)
            .padding(start = 16.dp, end = 12.dp, top = 14.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(8.dp))
        Text(Tipos.etiqueta(estado), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = Paleta.texto)
        Spacer(Modifier.width(6.dp))
        Text("$cuantos", style = MaterialTheme.typography.labelMedium, color = Paleta.texto2)
        Spacer(Modifier.weight(1f))
        Icon(if (plegada) Icons.Filled.ExpandMore else Icons.Filled.ExpandLess, if (plegada) "Desplegar" else "Plegar", tint = Paleta.texto2)
    }
}

/** Franja de aviso arriba de la lista: sesion caducada, sin conexion... */
@Composable
fun Aviso(
    texto: String,
    color: Color,
    accion: String? = null,
    modifier: Modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp),
    alPulsar: () -> Unit = {},
) {
    Surface(
        color = color.copy(alpha = 0.14f),
        shape = RoundedCornerShape(10.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(start = 12.dp, end = 4.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(texto, style = MaterialTheme.typography.bodySmall, color = Paleta.texto, modifier = Modifier.weight(1f))
            if (accion != null) TextButton(onClick = alPulsar) { Text(accion, color = color) }
        }
    }
}
