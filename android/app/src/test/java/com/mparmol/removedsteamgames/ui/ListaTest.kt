package com.mparmol.removedsteamgames.ui

import com.mparmol.removedsteamgames.datos.Evento
import com.mparmol.removedsteamgames.datos.Tipos
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class ListaTest {
    private val ahora = Instant.parse("2026-12-09T12:00:00Z")
    private fun ev(id: String, tipo: String, appid: Int = id.hashCode(), detectado: String = "2026-12-08T10:00:00Z", vence: String? = null, nombre: String = id) =
        Evento(id = id, tipo = tipo, appid = appid, nombre = nombre, detectado = detectado, vence = vence)

    @Test fun `una promocion con el plazo vencido ya no es gratis ahora`() {
        assertEquals(Tipos.YA_PASO, ev("a", Tipos.GRATIS, vence = "2026-12-07T18:00:00.000Z").estado(ahora))
        assertEquals(Tipos.GRATIS, ev("b", Tipos.GRATIS, vence = "2026-12-10T18:00:00.000Z").estado(ahora))
        assertEquals(Tipos.YA_PASO, ev("c", Tipos.ANUNCIADA, vence = "2026-12-01T00:00:00Z").estado(ahora))
        // sin fecha de fin: una promo gratis de hace meses ya termino; un preaviso no
        assertEquals(Tipos.YA_PASO, ev("e", Tipos.GRATIS, detectado = "2026-08-24T10:00:00Z").estado(ahora))
        assertEquals(Tipos.GRATIS, ev("f", Tipos.GRATIS, detectado = "2026-12-01T10:00:00Z").estado(ahora))
        assertEquals(Tipos.ANUNCIADA, ev("g", Tipos.ANUNCIADA, detectado = "2026-08-24T10:00:00Z").estado(ahora))
        // lo que no tiene plazo no caduca nunca
        assertEquals(Tipos.NO_COMPRABLE, ev("d", Tipos.NO_COMPRABLE, vence = "2026-01-01T00:00:00Z").estado(ahora))
    }

    @Test fun `secciones en orden y dentro del mas reciente al mas antiguo`() {
        val lista = listOf(
            ev("viejo", Tipos.ANUNCIADA, appid = 1, detectado = "2026-12-01T00:00:00Z"),
            ev("nuevo", Tipos.ANUNCIADA, appid = 2, detectado = "2026-12-09T00:00:00Z"),
            ev("plazo", Tipos.ANUNCIADA, appid = 3, detectado = "2026-11-01T00:00:00Z", vence = "2026-12-20T00:00:00Z"),
            ev("deseado", Tipos.ANUNCIADA, appid = 4, detectado = "2026-10-01T00:00:00Z"),
            ev("nc", Tipos.NO_COMPRABLE, appid = 5),
            ev("gratis", Tipos.GRATIS, appid = 6),
        )
        val s = agrupar(lista, ahora = ahora)
        assertEquals(listOf(Tipos.GRATIS, Tipos.ANUNCIADA, Tipos.NO_COMPRABLE), s.map { it.estado })
        assertEquals(listOf("nuevo", "viejo", "plazo", "deseado"), s[1].eventos.map { it.id })
    }

    @Test fun `ocultar funciones limitadas deja los null y los false`() {
        val lista = listOf(
            ev("limitado", Tipos.ANUNCIADA, appid = 1).copy(limitado = true),
            ev("normal", Tipos.ANUNCIADA, appid = 2).copy(limitado = false),
            ev("sin_mirar", Tipos.ANUNCIADA, appid = 3),
        )
        assertEquals(listOf("normal", "sin_mirar"), filtrar(lista, Filtro(ocultarLimitados = true), emptySet(), ahora).map { it.id })
        assertEquals(3, filtrar(lista, Filtro(), emptySet(), ahora).size)
        assertTrue(Filtro(ocultarLimitados = true).activo)
    }

    @Test fun `un juego con varios avisos sale una vez, con el mas reciente`() {
        val lista = listOf(
            // Climbros: anuncio con plazo ya vencido y reanuncio posterior sin plazo
            ev("c1", Tipos.ANUNCIADA, appid = 1, detectado = "2026-10-10T00:00:00Z", vence = "2026-10-30T00:00:00Z"),
            ev("c2", Tipos.ANUNCIADA, appid = 1, detectado = "2026-11-18T00:00:00Z"),
            // anuncio del curador con plazo futuro y RemGC despues sin el: se hereda
            ev("p1", Tipos.ANUNCIADA, appid = 2, detectado = "2026-12-05T00:00:00Z", vence = "2027-02-23T00:00:00Z")
                .let { it.copy(enlaces = it.enlaces.copy(anuncio = "https://anuncio")) },
            ev("p2", Tipos.ANUNCIADA, appid = 2, detectado = "2026-12-07T00:00:00Z"),
            // anunciado y despues retirado: ya no es "lo van a retirar"
            ev("r1", Tipos.ANUNCIADA, appid = 3, detectado = "2026-12-01T00:00:00Z"),
            ev("r2", Tipos.NO_COMPRABLE, appid = 3, detectado = "2026-12-08T00:00:00Z"),
            ev("solo", Tipos.GRATIS, appid = 4),
        )
        val u = unificar(lista, ahora).associateBy { it.appid }
        assertEquals(4, u.size)
        assertEquals("c2", u.getValue(1).id)
        assertEquals(null, u.getValue(1).vence)
        assertEquals("p2", u.getValue(2).id)
        assertEquals("2027-02-23T00:00:00Z", u.getValue(2).vence)
        assertEquals("https://anuncio", u.getValue(2).enlaces.anuncio)
        assertEquals(Tipos.NO_COMPRABLE, u.getValue(3).estado(ahora))
        assertEquals("solo", u.getValue(4).id)
    }

    @Test fun `filtro por texto, estado derivado, contenido y poseidos`() {
        val lista = listOf(
            ev("Hollow Knight", Tipos.ANUNCIADA, appid = 367520),
            ev("Caducado", Tipos.GRATIS, appid = 2, vence = "2026-12-01T00:00:00Z"),
            ev("Otro", Tipos.NO_COMPRABLE, appid = 3).copy(app_type = "dlc"),
        )
        assertEquals(listOf("Hollow Knight"), filtrar(lista, Filtro(texto = "hollow"), emptySet(), ahora).map { it.id })
        assertEquals(listOf("Hollow Knight"), filtrar(lista, Filtro(texto = "367520"), emptySet(), ahora).map { it.id })
        assertEquals(listOf("Caducado"), filtrar(lista, Filtro(estado = Tipos.YA_PASO), emptySet(), ahora).map { it.id })
        assertEquals(listOf("Otro"), filtrar(lista, Filtro(contenido = "dlc"), emptySet(), ahora).map { it.id })
        assertEquals(2, filtrar(lista, Filtro(ocultarPoseidos = true), setOf(367520), ahora).size)
        assertFalse(Filtro(texto = "x").activo)
        assertTrue(Filtro(soloHoy = true).activo)
    }

    @Test fun `imagen ausente usa la ruta de siempre, null es que no hay`() {
        val json = Json { ignoreUnknownKeys = true }
        val sinMirar = json.decodeFromString<Evento>("""{"id":"a","tipo":"retirado","appid":440}""")
        assertEquals("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/header.jpg", sinMirar.urlImagen)
        val sinImagen = json.decodeFromString<Evento>("""{"id":"a","tipo":"retirado","appid":440,"imagen":null}""")
        assertNull(sinImagen.urlImagen)
        val conHash = json.decodeFromString<Evento>("""{"id":"a","tipo":"retirado","appid":1,"imagen":"https://x/h.jpg","limitado":true}""")
        assertEquals("https://x/h.jpg", conHash.urlImagen)
        assertEquals(true, conHash.limitado)
    }

    @Test fun `fechas relativas en hora local`() {
        val madrid = ZoneId.of("Europe/Madrid")
        assertEquals("hace 5 min", Fechas.relativa("2026-12-09T11:55:00Z", ahora, madrid))
        assertEquals("hace 3 h", Fechas.relativa("2026-12-09T09:00:00Z", ahora, madrid))
        // 23:30 UTC del dia 7 son las 00:30 del 8 en Madrid: "ayer", no "hace dos dias"
        assertEquals("ayer 00:30", Fechas.relativa("2026-12-07T23:30:00Z", ahora, madrid))
        assertTrue(Fechas.relativa("2026-11-03T10:00:00Z", ahora, madrid).startsWith("3 nov"))
        assertEquals("2 d", Fechas.texto(Fechas.falta("2026-12-11T13:00:00Z", ahora)!!))
        assertNull(Fechas.falta("2026-12-01T00:00:00Z", ahora))
    }
}
