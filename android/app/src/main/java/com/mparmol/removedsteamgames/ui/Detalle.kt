package com.mparmol.removedsteamgames.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.mparmol.removedsteamgames.datos.Biblioteca
import com.mparmol.removedsteamgames.datos.Evento
import com.mparmol.removedsteamgames.datos.Tipos
import kotlinx.coroutines.launch

private fun nombreFuente(f: String) = when (f) {
    "remgc" -> "Hilo de RemGC"
    "curador" -> "Curador «Games at risk of removal»"
    "delistedgames" -> "delistedgames.com"
    "desarrollador" -> "Anuncio del desarrollador"
    "steam_editor" -> "El editor, en Steam"
    "pics" -> "Cambios de Steam (PICS)"
    "sweep" -> "Barrido del catálogo"
    "tienda" -> "Tienda de Steam"
    "seguimiento" -> "Seguimiento de un preaviso"
    "ultima_llamada" -> "Última llamada (menos de 72 h)"
    else -> f
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Detalle(ev: Evento, lotengo: Boolean, lodeseo: Boolean, alCerrar: () -> Unit) {
    ModalBottomSheet(
        onDismissRequest = alCerrar,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Paleta.superficie,
        contentColor = Paleta.texto,
    ) {
        ContenidoDetalle(ev, lotengo, lodeseo)
    }
}

@Composable
fun ContenidoDetalle(ev: Evento, lotengo: Boolean, lodeseo: Boolean) {
    val ctx = LocalContext.current
    val ambito = rememberCoroutineScope()
    val estado = ev.estado()
    fun abrir(url: String) = runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    Column(
        Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Cabecera(ev, estado, Modifier.fillMaxWidth().aspectRatio(PROPORCION_CABECERA).clip(RoundedCornerShape(10.dp)))

        Pastilla(estado)
        Text(ev.titulo, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        lineaDatos(ev).takeIf { it.isNotEmpty() }?.let { Text(it, color = Paleta.texto2) }
        Insignias(ev, estado, lotengo, lodeseo, nuevo = false)

        ev.vence?.let { v ->
            val falta = Fechas.falta(v)
            val texto = when {
                falta == null && ev.tipo == Tipos.ANUNCIADA -> "Tenía fecha de retirada el ${Fechas.completa(v)}"
                falta == null -> "La promoción terminó el ${Fechas.completa(v)}"
                ev.tipo == Tipos.ANUNCIADA -> "Se retira el ${Fechas.completa(v)} (en ${Fechas.texto(falta)})"
                else -> "Gratis hasta el ${Fechas.completa(v)} (quedan ${Fechas.texto(falta)})"
            }
            Aviso(texto, if (falta != null && Fechas.apremia(falta)) Paleta.urgente else colorDe(estado), modifier = Modifier)
        }

        if (ev.limitado == true) {
            Aviso(
                "Funciones de perfil limitadas: Steam aún está evaluando este juego, así que no " +
                    "aparece en los escaparates del perfil y sus logros no cuentan para los " +
                    "contadores globales.",
                androidx.compose.ui.graphics.Color(0xFFB0A5FF),
                modifier = Modifier,
            )
        }

        ev.detalle?.takeIf { it.isNotBlank() }?.let {
            Surface(color = Paleta.elevada, shape = RoundedCornerShape(8.dp)) {
                Text(
                    "«${it.trim()}»",
                    Modifier.padding(12.dp),
                    style = MaterialTheme.typography.bodySmall,
                    fontStyle = FontStyle.Italic,
                    color = Paleta.texto2,
                )
            }
        }

        // Steam no reporta bien los free-to-play sin jugar: la correccion manda.
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(
                checked = lotengo,
                onCheckedChange = { v -> ambito.launch { Biblioteca.marcarPoseido(ctx, ev.appid, v) } },
            )
            Text(if (lotengo) "Lo tienes en tu biblioteca" else "No lo tienes")
        }

        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val dato = @Composable { k: String, v: String ->
                Row { Text("$k  ", color = Paleta.texto2, style = MaterialTheme.typography.bodySmall); Text(v, style = MaterialTheme.typography.bodySmall) }
            }
            dato("Detectado", Fechas.completa(ev.detectado))
            ev.antiguedad?.let { dato("Último cambio en Steam", it) }
            dato("Fuente", nombreFuente(ev.fuente))
        }

        // En lo que aun se vende, lo util es Steam; en lo que ya no, buscar clave.
        val sigueALaVenta = ev.tipo in Tipos.CON_PLAZO && estado != Tipos.YA_PASO
        val principal = if (sigueALaVenta) ev.enlaces.steam to "Abrir en Steam" else ev.enlaces.allkeyshop to "Buscar clave en Allkeyshop"
        principal.first?.let { url -> Button(onClick = { abrir(url) }, Modifier.fillMaxWidth()) { Text(principal.second) } }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val secundarios = listOfNotNull(
                (if (sigueALaVenta) ev.enlaces.allkeyshop else ev.enlaces.steam)?.let { it to (if (sigueALaVenta) "Allkeyshop" else "Steam") },
                ev.enlaces.steamdb?.let { it to "SteamDB" },
                ev.enlaces.anuncio?.let { it to "Anuncio" },
            )
            for ((url, texto) in secundarios) {
                OutlinedButton(onClick = { abrir(url) }, Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 4.dp)) { Text(texto, maxLines = 1) }
            }
        }
    }
}
