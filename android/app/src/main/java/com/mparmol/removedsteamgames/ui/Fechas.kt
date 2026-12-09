package com.mparmol.removedsteamgames.ui

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Fechas para personas. El feed las da en UTC y la lista las pintaba tal cual
 * ("2026-12-09 07:14"): una hora menos que en Espana y sin decir si era de hoy.
 */
object Fechas {
    private val es = Locale("es", "ES")
    private val diaMes = DateTimeFormatter.ofPattern("d MMM", es)
    private val diaMesAnio = DateTimeFormatter.ofPattern("d MMM yyyy", es)
    private val hora = DateTimeFormatter.ofPattern("HH:mm", es)
    private val completa = DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm", es)

    fun instante(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

    /** "hace 5 min", "hace 3 h", "ayer 14:20", "3 dic", "3 dic 2025". */
    fun relativa(iso: String, ahora: Instant = Instant.now(), zona: ZoneId = ZoneId.systemDefault()): String {
        val t = instante(iso) ?: return iso.take(10)
        val min = Duration.between(t, ahora).toMinutes()
        val dia = t.atZone(zona).toLocalDate()
        val hoy = ahora.atZone(zona).toLocalDate()
        return when {
            min < 1 -> "ahora"
            min < 60 -> "hace $min min"
            dia == hoy -> "hace ${min / 60} h"
            dia == hoy.minusDays(1) -> "ayer ${hora.format(t.atZone(zona))}"
            dia.year == hoy.year -> diaMes.format(t.atZone(zona))
            else -> diaMesAnio.format(t.atZone(zona))
        }
    }

    fun completa(iso: String, zona: ZoneId = ZoneId.systemDefault()): String =
        instante(iso)?.let { completa.format(it.atZone(zona)) } ?: iso

    fun esDeHoy(iso: String, ahora: Instant = Instant.now(), zona: ZoneId = ZoneId.systemDefault()): Boolean =
        instante(iso)?.atZone(zona)?.toLocalDate() == ahora.atZone(zona).toLocalDate()

    /** Cuanto falta: "5 h", "2 d". Null si ya paso. */
    fun falta(iso: String?, ahora: Instant = Instant.now()): Duration? =
        instante(iso)?.let { Duration.between(ahora, it) }?.takeIf { !it.isNegative }

    fun texto(d: Duration): String = when {
        d.toHours() < 1 -> "${d.toMinutes()} min"
        d.toHours() < 48 -> "${d.toHours()} h"
        else -> "${d.toDays()} d"
    }

    /** Menos de 72 h: es lo que el backend llama "ultima llamada". */
    fun apremia(d: Duration) = d.toHours() < 72
}
