package com.mparmol.removedsteamgames.ui

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.mparmol.removedsteamgames.LoginActivity
import com.mparmol.removedsteamgames.datos.Biblioteca
import com.mparmol.removedsteamgames.notif.Canales
import com.mparmol.removedsteamgames.notif.Prueba
import com.mparmol.removedsteamgames.notif.Topic
import com.mparmol.removedsteamgames.notif.Topics
import kotlinx.coroutines.launch

@Composable
private fun Bloque(titulo: String, explicacion: String? = null, contenido: @Composable ColumnScope.() -> Unit) {
    Surface(
        color = Paleta.superficie,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(titulo, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            explicacion?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Paleta.texto2) }
            contenido()
        }
    }
}

@Composable
private fun Interruptor(t: Topic, activo: Boolean, alCambiar: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(t.etiqueta)
            Text(t.descripcion, style = MaterialTheme.typography.bodySmall, color = Paleta.texto2)
        }
        Switch(checked = activo, onCheckedChange = alCambiar)
    }
}

@Composable
fun Ajustes() {
    val ctx = LocalContext.current
    val ambito = rememberCoroutineScope()
    val eventosActivos by Topics.eventosActivos(ctx).collectAsStateWithLifecycle(initialValue = Topics.EVENTOS_POR_DEFECTO)
    val contenidosActivos by Topics.contenidosActivos(ctx).collectAsStateWithLifecycle(initialValue = Topics.CONTENIDOS_POR_DEFECTO)
    val avisarPoseidos by Topics.avisarPoseidos(ctx).collectAsStateWithLifecycle(initialValue = false)
    val config by Biblioteca.config(ctx).collectAsStateWithLifecycle(initialValue = Biblioteca.Config("", "", null))
    val poseidos by Biblioteca.poseidos(ctx).collectAsStateWithLifecycle(initialValue = emptySet())

    var diagnostico by remember { mutableStateOf<String?>(null) }
    var comprobando by remember { mutableStateOf(false) }
    var clave by remember(config.clave) { mutableStateOf(config.clave) }
    var steamId by remember(config.steamId) { mutableStateOf(config.steamId) }
    var estadoSync by remember { mutableStateOf<String?>(null) }
    var sincronizando by remember { mutableStateOf(false) }

    fun sincronizar(tarea: suspend () -> String) {
        sincronizando = true
        ambito.launch {
            estadoSync = tarea()
            sincronizando = false
        }
    }

    // al volver del login se sincroniza solo: es lo que espera cualquiera
    val lanzarLogin = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        sincronizar { Biblioteca.sincronizarConSesion(ctx) }
    }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 6.dp)) {
        item {
            Bloque(
                "Tu cuenta de Steam",
                "Con sesión iniciada la lista es exacta e incluye los free-to-play, que la API " +
                    "pública no devuelve. Se sincroniza sola al abrir la app y cada pocas horas. " +
                    "La sesión se queda en este móvil: no se envía a ningún servidor.",
            ) {
                val estado = when {
                    config.caducada != null ->
                        "La sesión caducó el ${Fechas.completa(config.caducada!!)}. La lista de lo que tienes es de antes."
                    config.sincronizado != null ->
                        "${poseidos.size} juegos · sincronizado ${Fechas.relativa(config.sincronizado!!)}"
                    else -> "Sin sincronizar todavía"
                }
                Text(
                    estadoSync ?: estado,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (config.caducada != null) Paleta.urgente else Paleta.acento,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { lanzarLogin.launch(Intent(ctx, LoginActivity::class.java)) }) {
                        Text(if (config.caducada != null) "Volver a iniciar sesión" else "Iniciar sesión")
                    }
                    OutlinedButton(
                        onClick = { sincronizar { Biblioteca.sincronizarSiToca(ctx, forzar = true) ?: "No hay sesión ni clave de API." } },
                        enabled = !sincronizando,
                    ) { Text(if (sincronizando) "Sincronizando…" else "Sincronizar ahora") }
                }
            }
        }
        item {
            Bloque("Sin iniciar sesión", "Con clave de API y perfil público. No incluye los free-to-play sin jugar.") {
                OutlinedTextField(
                    value = steamId,
                    onValueChange = { steamId = it },
                    label = { Text("SteamID64 o nombre del perfil") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = clave,
                    onValueChange = { clave = it },
                    label = { Text("Clave de la API de Steam") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions.Default,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedButton(
                    onClick = { sincronizar { Biblioteca.sincronizar(ctx, clave, steamId) } },
                    enabled = !sincronizando,
                ) { Text("Sincronizar con la API") }
            }
        }
        item {
            Bloque("Qué te aviso", "Lo que apagues deja de notificarse y deja de aparecer en la lista.") {
                for (t in Topics.EVENTOS) {
                    Interruptor(t, t.id in eventosActivos) { v -> ambito.launch { Topics.cambiarEvento(ctx, t.id, v) } }
                }
                Interruptor(
                    Topic("poseidos", "Avisar también de lo que ya tengo", "Si lo tienes en tu biblioteca no hay nada que hacer", false),
                    avisarPoseidos,
                ) { v -> ambito.launch { Topics.cambiarAvisarPoseidos(ctx, v) } }
            }
        }
        item {
            Bloque(
                "Qué contenido te interesa",
                "Se aplica a los retirados y a los que dejan de venderse, que son el grueso del " +
                    "volumen. Los preavisos y los gratis llegan siempre, sean del contenido que sean.",
            ) {
                for (t in Topics.CONTENIDOS) {
                    Interruptor(t, t.id in contenidosActivos) { v -> ambito.launch { Topics.cambiarContenido(ctx, t.id, v) } }
                }
            }
        }
        item {
            Bloque(
                "Diagnóstico de notificaciones",
                "Si el feed se actualiza pero no llegan avisos, casi siempre es que el móvil no " +
                    "está suscrito. Esto lo comprueba y lo reintenta.",
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            comprobando = true
                            ambito.launch {
                                diagnostico = Topics.diagnostico(ctx)
                                comprobando = false
                            }
                        },
                        enabled = !comprobando,
                    ) { Text(if (comprobando) "Comprobando…" else "Comprobar") }
                    OutlinedButton(onClick = { diagnostico = Prueba.enviar(ctx) }) { Text("Notificación de prueba") }
                }
                // Enterrado en los ajustes de Android no lo encuentra nadie, y es lo
                // que decide si un aviso urgente atraviesa el modo No molestar.
                if (!Canales.puedeSaltarseDnd(ctx)) {
                    OutlinedButton(
                        onClick = {
                            runCatching {
                                ctx.startActivity(
                                    Intent(android.provider.Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
                                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                                )
                            }
                        },
                    ) { Text("Permitir saltarse No molestar") }
                }
                diagnostico?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Paleta.acento) }
            }
        }
    }
}
