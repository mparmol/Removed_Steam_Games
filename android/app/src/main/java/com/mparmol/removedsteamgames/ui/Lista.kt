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
) {
    val activo get() = estado != null || contenido != null || ocultarPoseidos || soloHoy
}

data class Seccion(val estado: String, val eventos: List<Evento>)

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
            (!f.soloHoy || esDeHoy(ev.detectado))
    }
}

/**
 * Agrupa por estado en el orden de [Tipos.ORDEN]. Dentro de cada seccion:
 * lo deseado primero (es lo que de verdad quieres no perderte), despues lo que
 * tiene plazo, del mas cercano al mas lejano, y el resto del mas reciente al mas
 * antiguo.
 */
fun agrupar(eventos: List<Evento>, deseados: Set<Int>, ahora: Instant = Instant.now()): List<Seccion> {
    val porEstado = eventos.groupBy { it.estado(ahora) }
    val conocidos = Tipos.ORDEN.filter { it in porEstado }
    // un estado nuevo que aun no conozcamos va al final, pero se ve
    val nuevos = porEstado.keys.filter { it !in Tipos.ORDEN }.sorted()
    return (conocidos + nuevos).map { estado ->
        val lista = porEstado.getValue(estado).sortedWith(
            compareBy<Evento> { if (it.appid in deseados) 0 else 1 }
                .thenBy { Fechas.instante(it.vence)?.takeIf { _ -> estado != Tipos.YA_PASO } ?: Instant.MAX }
                .thenByDescending { it.detectado },
        )
        Seccion(estado, lista)
    }
}
