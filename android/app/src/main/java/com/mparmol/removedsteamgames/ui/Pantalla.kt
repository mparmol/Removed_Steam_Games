package com.mparmol.removedsteamgames.ui

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.mparmol.removedsteamgames.LoginActivity
import com.mparmol.removedsteamgames.datos.Biblioteca
import com.mparmol.removedsteamgames.datos.Evento
import com.mparmol.removedsteamgames.datos.Feed
import com.mparmol.removedsteamgames.datos.Tipos
import com.mparmol.removedsteamgames.notif.Topics
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * @param abrirId evento que pide abrir una notificacion; se consume al mostrarlo.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Pantalla(abrirId: String?, alConsumirId: () -> Unit) {
    val ctx = LocalContext.current
    val ambito = rememberCoroutineScope()

    var eventos by remember { mutableStateOf(Feed.cacheado(ctx)) }
    var actualizado by remember { mutableStateOf(Feed.actualizado(ctx)) }
    var cargando by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var seleccionado by remember { mutableStateOf<Evento?>(null) }
    var enAjustes by rememberSaveable { mutableStateOf(false) }

    // Lo que llego desde la ultima visita se marca como nuevo. Se relee al volver a
    // primer plano, que es cuando ON_STOP acaba de guardar hasta donde se llego.
    var vistoHasta by remember { mutableStateOf<String?>(null) }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { ambito.launch { vistoHasta = Feed.vistoHasta(ctx) ?: "" } }

    val poseidos by Biblioteca.poseidos(ctx).collectAsStateWithLifecycle(initialValue = emptySet())
    val deseados by Biblioteca.deseados(ctx).collectAsStateWithLifecycle(initialValue = emptySet())
    val config by Biblioteca.config(ctx).collectAsStateWithLifecycle(initialValue = Biblioteca.Config("", "", null))
    val eventosActivos by Topics.eventosActivos(ctx).collectAsStateWithLifecycle(initialValue = Topics.EVENTOS_POR_DEFECTO)
    val contenidosActivos by Topics.contenidosActivos(ctx).collectAsStateWithLifecycle(initialValue = Topics.CONTENIDOS_POR_DEFECTO)

    /**
     * Feed y biblioteca a la vez. La biblioteca solo se sincronizaba a mano y por eso
     * salian como "no la tienes" juegos comprados despues: ahora va en cada refresco
     * (si tiene mas de [Biblioteca.EDAD_MAXIMA_MIN] min, o siempre si se fuerza).
     */
    fun refrescar(forzar: Boolean = false) {
        if (cargando) return
        cargando = true
        error = null
        ambito.launch {
            launch { runCatching { Biblioteca.sincronizarSiToca(ctx, forzar) } }
            runCatching { Feed.descargar(ctx) }
                .onSuccess { eventos = it; actualizado = Feed.actualizado(ctx) }
                .onFailure { error = it.message ?: "no se pudo actualizar" }
            cargando = false
        }
    }

    // Al volver a la app, no solo al abrirla: es lo que hace quien vuelve de comprar
    // algo en el PC. `refrescar` ya se salta la biblioteca si es reciente.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { refrescar() }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { ambito.launch { Feed.marcarVisto(ctx) } }

    val lanzarLogin = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        ambito.launch { Biblioteca.sincronizarConSesion(ctx) }
    }

    // abrir el evento de la notificacion en cuanto este en la lista
    LaunchedEffect(abrirId, eventos) {
        val id = abrirId ?: return@LaunchedEffect
        eventos.firstOrNull { it.id == id }?.let { seleccionado = it; alConsumirId() }
    }

    BackHandler(enabled = enAjustes) { enAjustes = false }

    Scaffold(
        containerColor = Paleta.fondo,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Paleta.fondo),
                navigationIcon = {
                    if (enAjustes) IconButton(onClick = { enAjustes = false }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Volver") }
                },
                title = {
                    Column {
                        Text(if (enAjustes) "Ajustes" else "Juegos retirados", fontWeight = FontWeight.Bold)
                        if (!enAjustes) {
                            Text(
                                actualizado?.let { "Actualizado ${Fechas.relativa(it.toString())}" } ?: "Sin datos todavía",
                                style = MaterialTheme.typography.labelSmall,
                                color = Paleta.texto2,
                            )
                        }
                    }
                },
                actions = {
                    if (!enAjustes) {
                        IconButton(onClick = { refrescar(forzar = true) }, enabled = !cargando) { Icon(Icons.Filled.Refresh, "Actualizar") }
                        IconButton(onClick = { enAjustes = true }) { Icon(Icons.Filled.Settings, "Ajustes") }
                    }
                },
            )
        },
    ) { pad ->
        Box(Modifier.padding(pad)) {
            if (enAjustes) {
                Ajustes()
            } else {
                PullToRefreshBox(isRefreshing = cargando, onRefresh = { refrescar(forzar = true) }) {
                    Listado(
                        eventos = remember(eventos, eventosActivos, contenidosActivos) {
                            unificar(eventos).filter { Topics.visible(it, eventosActivos, contenidosActivos) }
                        },
                        poseidos = poseidos,
                        deseados = deseados,
                        vistoHasta = vistoHasta,
                        avisos = {
                            error?.let { Aviso("Sin conexión: mostrando lo último guardado", Paleta.urgente) }
                            when {
                                config.caducada != null -> Aviso(
                                    "Tu sesión de Steam caducó: «La tienes» puede no estar al día " +
                                        "(última sincronización ${config.sincronizado?.let { Fechas.relativa(it) } ?: "nunca"}).",
                                    Paleta.urgente, "Iniciar sesión",
                                ) { lanzarLogin.launch(Intent(ctx, LoginActivity::class.java)) }
                                config.sincronizado == null && poseidos.isEmpty() -> Aviso(
                                    "Conecta tu cuenta de Steam para marcar lo que ya tienes.",
                                    Paleta.acento, "Conectar",
                                ) { lanzarLogin.launch(Intent(ctx, LoginActivity::class.java)) }
                            }
                        },
                        alPulsar = { seleccionado = it },
                        alMarcar = { appid, tengo -> ambito.launch { Biblioteca.marcarPoseido(ctx, appid, tengo) } },
                    )
                }
            }
        }
    }

    seleccionado?.let { ev -> Detalle(ev, ev.appid in poseidos, ev.appid in deseados) { seleccionado = null } }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun Listado(
    eventos: List<Evento>,
    poseidos: Set<Int>,
    deseados: Set<Int>,
    vistoHasta: String?,
    avisos: @Composable () -> Unit,
    alPulsar: (Evento) -> Unit,
    alMarcar: (Int, Boolean) -> Unit,
) {
    var filtro by rememberSaveable(stateSaver = FiltroSaver) { mutableStateOf(Filtro()) }
    var plegadas by rememberSaveable { mutableStateOf(Tipos.PLEGADAS.toList()) }

    // El filtro sobrevive a cerrar la app (la busqueda no: es de un momento). Se lee una
    // vez y despues se guarda en cada cambio; hasta leerlo no se guarda nada, para no
    // pisar lo guardado con el filtro vacio del arranque.
    val ctx = LocalContext.current
    var filtroLeido by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!filtroLeido) {
            filtro = FiltroGuardado.leer(ctx).copy(texto = filtro.texto)
            filtroLeido = true
        }
    }
    LaunchedEffect(filtro.copy(texto = ""), filtroLeido) {
        if (filtroLeido) FiltroGuardado.guardar(ctx, filtro)
    }

    val ahora = remember(eventos) { Instant.now() }
    val visibles = remember(eventos, filtro, poseidos) { filtrar(eventos, filtro, poseidos, ahora) }
    val secciones = remember(visibles) { agrupar(visibles, ahora) }

    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { avisos() }
        item {
            BarraFiltro(eventos, poseidos, filtro, ahora) { filtro = it }
        }

        if (secciones.isEmpty()) {
            item {
                Text(
                    if (eventos.isEmpty()) "Cargando…" else "Nada que mostrar con estos filtros.",
                    Modifier.fillMaxWidth().padding(32.dp),
                    color = Paleta.texto2,
                )
            }
        }

        for (s in secciones) {
            // con un estado elegido en el filtro no tiene sentido verlo plegado
            val plegada = filtro.estado == null && s.estado in plegadas
            stickyHeader(key = "h_" + s.estado) {
                CabeceraSeccion(s.estado, s.eventos.size, plegada) {
                    plegadas = if (plegada) plegadas - s.estado else plegadas + s.estado
                }
            }
            if (!plegada) {
                items(s.eventos, key = { it.id }) { ev ->
                    Tarjeta(
                        ev = ev,
                        estado = s.estado,
                        lotengo = ev.appid in poseidos,
                        lodeseo = ev.appid in deseados,
                        nuevo = !vistoHasta.isNullOrEmpty() && ev.detectado > vistoHasta,
                        alPulsar = { alPulsar(ev) },
                        alMarcar = { alMarcar(ev.appid, it) },
                    )
                }
            }
        }
    }
}

private val FiltroSaver = androidx.compose.runtime.saveable.listSaver<Filtro, Any?>(
    save = { listOf(it.texto, it.estado, it.contenido, it.ocultarPoseidos, it.soloHoy, it.ocultarLimitados) },
    restore = { Filtro(it[0] as String, it[1] as String?, it[2] as String?, it[3] as Boolean, it[4] as Boolean, it[5] as Boolean) },
)

/** Busqueda y UN boton de filtro. Lo que se deja casi siempre en "Todo" no ocupa sitio. */
@Composable
private fun BarraFiltro(eventos: List<Evento>, poseidos: Set<Int>, f: Filtro, ahora: Instant, alCambiar: (Filtro) -> Unit) {
    var abierto by remember { mutableStateOf(false) }

    Column(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = f.texto,
                onValueChange = { alCambiar(f.copy(texto = it)) },
                placeholder = { Text("Buscar juego") },
                leadingIcon = { Icon(Icons.Filled.Search, null) },
                trailingIcon = {
                    if (f.texto.isNotEmpty()) IconButton(onClick = { alCambiar(f.copy(texto = "")) }) { Icon(Icons.Filled.Close, "Borrar") }
                },
                singleLine = true,
                shape = RoundedCornerShape(24.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    unfocusedContainerColor = Paleta.superficie,
                    focusedContainerColor = Paleta.superficie,
                    unfocusedBorderColor = Paleta.superficie,
                ),
                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
            )
            Spacer(Modifier.width(8.dp))
            Box {
                FilledTonalIconButton(onClick = { abierto = true }) {
                    BadgedBox(badge = { if (f.activo) Badge(containerColor = Paleta.acento) }) {
                        Icon(Icons.Filled.FilterList, "Filtro")
                    }
                }
                MenuFiltro(abierto, { abierto = false }, eventos, poseidos, f, ahora, alCambiar)
            }
        }

        if (f.activo) {
            // resumen de lo activo, con una X: nadie tiene que recordar que filtro dejo puesto
            val partes = listOfNotNull(
                f.estado?.let { Tipos.etiqueta(it) },
                f.contenido?.let { Tipos.etiquetaContenido(it) },
                "Sin los que tengo".takeIf { f.ocultarPoseidos },
                "Solo hoy".takeIf { f.soloHoy },
                "Sin funciones limitadas".takeIf { f.ocultarLimitados },
            )
            InputChip(
                selected = true,
                onClick = { alCambiar(Filtro(texto = f.texto)) },
                label = { Text(partes.joinToString(" · ")) },
                trailingIcon = { Icon(Icons.Filled.Close, "Quitar filtros", Modifier.size(16.dp)) },
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

@Composable
private fun MenuFiltro(
    abierto: Boolean,
    alCerrar: () -> Unit,
    eventos: List<Evento>,
    poseidos: Set<Int>,
    f: Filtro,
    ahora: Instant,
    alCambiar: (Filtro) -> Unit,
) {
    // Los recuentos respetan el resto de filtros: "Lo van a retirar (12)" tiene que
    // ser lo que se vera al pulsarlo, no el total del feed.
    val porEstado = remember(eventos, f, poseidos) {
        filtrar(eventos, f.copy(estado = null), poseidos, ahora).groupingBy { it.estado(ahora) }.eachCount()
    }
    val porContenido = remember(eventos, f, poseidos) {
        filtrar(eventos, f.copy(contenido = null), poseidos, ahora).groupingBy { it.app_type }.eachCount()
    }

    DropdownMenu(expanded = abierto, onDismissRequest = alCerrar, containerColor = Paleta.elevada) {
        Titulo("Estado")
        Opcion("Todo", porEstado.values.sum(), f.estado == null, null) { alCambiar(f.copy(estado = null)) }
        for (e in Tipos.ORDEN.filter { it in porEstado }) {
            Opcion(Tipos.etiqueta(e), porEstado.getValue(e), f.estado == e, colorDe(e)) { alCambiar(f.copy(estado = e)) }
        }
        HorizontalDivider(Modifier.padding(vertical = 4.dp))
        Titulo("Contenido")
        Opcion("Cualquiera", porContenido.values.sum(), f.contenido == null, null) { alCambiar(f.copy(contenido = null)) }
        for ((c, n) in porContenido.entries.sortedByDescending { it.value }) {
            Opcion(Tipos.etiquetaContenido(c), n, f.contenido == c, null) { alCambiar(f.copy(contenido = c)) }
        }
        HorizontalDivider(Modifier.padding(vertical = 4.dp))
        if (poseidos.isNotEmpty()) {
            Opcion("Ocultar los que tengo", null, f.ocultarPoseidos, null) { alCambiar(f.copy(ocultarPoseidos = !f.ocultarPoseidos)) }
        }
        Opcion("Solo lo de hoy", null, f.soloHoy, null) { alCambiar(f.copy(soloHoy = !f.soloHoy)) }
        Opcion("Ocultar «Funciones limitadas»", null, f.ocultarLimitados, null) {
            alCambiar(f.copy(ocultarLimitados = !f.ocultarLimitados))
        }
    }
}

@Composable
private fun Titulo(texto: String) {
    Text(
        texto.uppercase(),
        Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
        style = MaterialTheme.typography.labelSmall,
        color = Paleta.texto2,
        fontWeight = FontWeight.Bold,
    )
}

@Composable
private fun Opcion(texto: String, cuantos: Int?, marcada: Boolean, color: androidx.compose.ui.graphics.Color?, alPulsar: () -> Unit) {
    DropdownMenuItem(
        text = { Text(if (cuantos != null) "$texto ($cuantos)" else texto, fontWeight = if (marcada) FontWeight.SemiBold else null) },
        onClick = alPulsar,
        leadingIcon = {
            if (color != null) Box(Modifier.size(10.dp).clip(CircleShape).background(color))
            else Spacer(Modifier.size(10.dp))
        },
        trailingIcon = { if (marcada) Icon(Icons.Filled.Check, null, tint = Paleta.acento) },
    )
}
