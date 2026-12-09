package com.mparmol.removedsteamgames.datos

import kotlinx.serialization.Serializable

/** Un evento tal y como lo publica el backend en feed/latest.json. */
@Serializable
data class Evento(
    val id: String,
    val tipo: String,
    val appid: Int,
    val nombre: String = "",
    val app_type: String = "otro",
    val detectado: String = "",
    val fuente: String = "",
    /** Último precio conocido antes de desaparecer; Steam ya no lo da una vez retirado. */
    val precio: String? = null,
    /** Países donde sigue a la venta, o el extracto del aviso del estudio. */
    val detalle: String? = null,
    /** Nota estilo SteamDB (porcentaje ponderado por número de reseñas). */
    val nota: Double? = null,
    val resenas: Int = 0,
    /** Días desde el último cambio de la app en Steam. Null si no se pudo fechar. */
    val antiguedad_dias: Int? = null,
    val vence: String? = null,
    val enlaces: Enlaces = Enlaces(),
    val confianza: String = "confirmado",
    /**
     * Cabecera 460x215 que captura el backend mientras el juego sigue visible: las
     * fichas nuevas guardan las imagenes bajo un hash y la ruta de siempre da 404.
     * AUSENTE (aun no mirado) vale [SIN_MIRAR]; `null` es que no hay imagen.
     */
    val imagen: String? = SIN_MIRAR,
    /** "Profile Features Limited" en la tienda. Null si no se sabe. */
    val limitado: Boolean? = null,
) {
    val titulo: String get() = nombre.ifBlank { "appid $appid" }

    /** Lo que se pinta: la del feed, la ruta de siempre si aun no se miro, o nada. */
    val urlImagen: String? get() = when (imagen) {
        SIN_MIRAR -> "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/$appid/header.jpg"
        else -> imagen
    }

    /**
     * El estado que se ENSENA, que no siempre es el `tipo`: una promocion cuyo plazo
     * ya paso no es "Gratis ahora" (habia gratis_activo de hace tres semanas en esa
     * seccion), ni un preaviso vencido sigue siendo una oportunidad.
     */
    fun estado(ahora: java.time.Instant = java.time.Instant.now()): String {
        if (tipo !in Tipos.CON_PLAZO) return tipo
        val fin = vence?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
        if (fin != null) return if (fin.isBefore(ahora)) Tipos.YA_PASO else tipo
        // Una promocion gratis dura dias. Sin fecha de fin, una de hace mas de dos
        // semanas ya termino: Deponia y Dokimon Quest seguian como "Gratis ahora"
        // tres meses y medio despues. Los preavisos sin fecha no: siguen comprables
        // hasta que el backend ve la retirada y los cierra.
        val visto = runCatching { java.time.Instant.parse(detectado) }.getOrNull()
        val vieja = visto != null && java.time.Duration.between(visto, ahora).toDays() > Tipos.DIAS_PROMO_SIN_FECHA
        return if (vieja && tipo != Tipos.ANUNCIADA) Tipos.YA_PASO else tipo
    }

    companion object {
        const val SIN_MIRAR = "\u0000"
    }

    /** "82% (4.659)" — vacío si el juego no tiene reseñas. */
    val valoracion: String? get() = nota?.let {
        "${it.toInt()}%" + if (resenas > 0) " (${"%,d".format(resenas)})" else ""
    }

    /**
     * Lo que el feed fecha es cuándo lo vimos nosotros, no cuándo pasó. Cuando Steam
     * deja fecharlo se dice, para no vender como novedad algo de hace meses.
     */
    val antiguedad: String? get() = antiguedad_dias?.let {
        when {
            it <= 2 -> null
            it < 30 -> "hace $it días"
            it < 60 -> "hace un mes"
            else -> "hace ${it / 30} meses"
        }
    }
}

@Serializable
data class Enlaces(
    val steam: String? = null,
    val steamdb: String? = null,
    val allkeyshop: String? = null,
    val anuncio: String? = null,
)

/** Etiquetas de los tipos de evento, para no repetir cadenas por toda la UI. */
object Tipos {
    const val RETIRADO = "retirado"
    const val ANUNCIADA = "retirada_anunciada"
    const val GRATIS = "gratis_activo"
    const val GRATIS_PROXIMO = "gratis_proximo"
    const val FINDE = "finde_gratis"
    /** Retirado del sistema por falso positivo masivo; solo queda en el archivo viejo. */
    const val REVIVIDO = "revivido"

    /** No comprable aquí pero vivo en otros mercados. Solo feed, nunca notificación. */
    const val REGIONAL = "bloqueo_regional"

    /** La ficha sigue publicada pero no hay forma de comprarlo en ningún mercado. */
    const val NO_COMPRABLE = "no_comprable"

    /** Estado derivado, no viene del feed: promocion o preaviso con el plazo vencido. */
    const val YA_PASO = "ya_paso"
    val CON_PLAZO = setOf(GRATIS, GRATIS_PROXIMO, FINDE, ANUNCIADA)
    const val DIAS_PROMO_SIN_FECHA = 14L

    /** Orden de las secciones: primero lo que aun se puede aprovechar. */
    val ORDEN = listOf(GRATIS, ANUNCIADA, GRATIS_PROXIMO, FINDE, NO_COMPRABLE, RETIRADO, REGIONAL, YA_PASO)

    /** El grueso del volumen y nada que hacer con ellos: empiezan plegados. */
    val PLEGADAS = setOf(NO_COMPRABLE, RETIRADO, REGIONAL, YA_PASO)

    fun etiqueta(tipo: String) = when (tipo) {
        RETIRADO -> "Retirado"
        ANUNCIADA -> "Lo van a retirar"
        GRATIS -> "Gratis ahora"
        YA_PASO -> "Ya pasó"
        GRATIS_PROXIMO -> "Pronto gratis"
        FINDE -> "Finde gratis"
        REVIVIDO -> "Ha vuelto"
        REGIONAL -> "Bloqueado en España"
        NO_COMPRABLE -> "Ya no se vende"
        else -> tipo
    }

    fun etiquetaContenido(t: String) = when (t) {
        "game" -> "Juego"
        "dlc" -> "DLC"
        "music" -> "Banda sonora"
        "demo" -> "Demo"
        "playtest" -> "Playtest"
        "hardware" -> "Hardware"
        "video" -> "Vídeo"
        "application" -> "Software"
        else -> "Otro"
    }
}
