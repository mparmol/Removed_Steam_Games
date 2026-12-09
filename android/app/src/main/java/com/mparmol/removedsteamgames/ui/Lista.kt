package com.mparmol.removedsteamgames.ui

import com.mparmol.removedsteamgames.datos.Evento
import com.mparmol.removedsteamgames.datos.Tipos
import java.time.Instant

/**
 * Lo que el usuario ha pedido ver. Todo null/false es "Todo", que es como lo deja
 * casi siempre: por eso los filtros viven en un desplegable y no en tres filas de
 * chips que ocupaban media pantalla.
 */
data class Filtro(
    val texto: String = "",
    val estado: String? = null,
    val contenido: String? = null,
    val ocultarPoseidos: Boolean = false,
    val soloHoy: Boolean = false,
    /** Juegos con "Profile Features Limited": sus logros no cuentan para el perfil. */
    val ocultarLimitados: Boolean = false,
) {
    val activo get() = estado != null || contenido != null || ocultarPoseidos || soloHoy || ocultarLimitados
}

data class Seccion(val estado: String, val eventos: List<Evento>)

private fun Evento.cuando(): Instant = Fechas.instante(detectado) ?: Instant.EPOCH

/**
 * Un juego, una tarjeta. El feed es un registro de avisos y un mismo juego puede tener
 * varios: RemGC y el curador anuncian la misma retirada con dias de diferencia (21
 * juegos el 9 de diciembre; Climbros, cuatro), o se anuncia y despues se retira de
 * verdad y salia a la vez en "Lo van a retirar" y en "Ya no se vende".
 *
 * Manda el aviso mas reciente, que es el estado actual. De los anteriores solo se
 * aprovecha lo que le falte y siga valiendo: un plazo del mismo tipo aun por llegar
 * y el enlace al anuncio.
 */
fun unificar(eventos: List<Evento>, ahora: Instant = Instant.now()): List<Evento> =
    eventos.groupBy { it.appid }.values.map { grupo ->
        val ultimo = grupo.maxBy { it.cuando() }
        if (grupo.size == 1) return@map ultimo
        val plazo = ultimo.vence ?: grupo
            .filter { it.tipo == ultimo.tipo }
            .mapNotNull { it.vence }
            .filter { Fechas.instante(it)?.isAfter(ahora) == true }
            .minByOrNull { Fechas.instante(it)!! }
        val anuncio = ultimo.enlaces.anuncio
            ?: grupo.sortedByDescending { it.cuando() }.firstNotNullOfOrNull { it.enlaces.anuncio }
        ultimo.copy(vence = plazo, enlaces = ultimo.enlaces.copy(anuncio = anuncio))
    }

/** Lo que pasa los filtros, sin agrupar: sirve tambien para los recuentos del menu. */
fun filtrar(
    eventos: List<Evento>,
    f: Filtro,
    poseidos: Set<Int>,
    ahora: Instant = Instant.now(),
    esDeHoy: (String) -> Boolean = { Fechas.esDeHoy(it, ahora) },
): List<Evento> {
    val q = f.texto.trim()
    return eventos.filter { ev ->
        (q.isEmpty() || ev.titulo.contains(q, ignoreCase = true) || ev.appid.toString() == q) &&
            (f.estado == null || ev.estado(ahora) == f.estado) &&
            (f.contenido == null || ev.app_type == f.contenido) &&
            (!f.ocultarPoseidos || ev.appid !in poseidos) &&
            (!f.soloHoy || esDeHoy(ev.detectado)) &&
            (!f.ocultarLimitados || ev.limitado != true)
    }
}

/**
 * Agrupa por estado en el orden de [Tipos.ORDEN]. Dentro de cada seccion, del aviso
 * mas reciente al mas antiguo: es lo que se espera al abrir la app tras una
 * notificacion. Hubo un orden "deseados, luego plazo, luego reciente" y dejaba arriba
 * deseados de agosto; el deseo y el plazo ya se ven en las insignias de cada tarjeta.
 */
fun agrupar(eventos: List<Evento>, ahora: Instant = Instant.now()): List<Seccion> {
    val porEstado = eventos.groupBy { it.estado(ahora) }
    val conocidos = Tipos.ORDEN.filter { it in porEstado }
    // un estado nuevo que aun no conozcamos va al final, pero se ve
    val nuevos = porEstado.keys.filter { it !in Tipos.ORDEN }.sorted()
    return (conocidos + nuevos).map { estado ->
        Seccion(estado, porEstado.getValue(estado).sortedByDescending { it.cuando() })
    }
}
