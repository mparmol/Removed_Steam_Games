package com.mparmol.removedsteamgames.ui

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.mparmol.removedsteamgames.datos.ajustes
import kotlinx.coroutines.flow.first

/** El filtro de la lista, guardado entre sesiones. La busqueda por texto no se guarda. */
object FiltroGuardado {
    private val ESTADO = stringPreferencesKey("filtro_estado")
    private val CONTENIDO = stringPreferencesKey("filtro_contenido")
    private val OCULTAR_POSEIDOS = booleanPreferencesKey("filtro_ocultar_poseidos")
    private val SOLO_HOY = booleanPreferencesKey("filtro_solo_hoy")
    private val OCULTAR_LIMITADOS = booleanPreferencesKey("filtro_ocultar_limitados")

    suspend fun leer(ctx: Context): Filtro = runCatching {
        val p = ctx.ajustes.data.first()
        Filtro(
            estado = p[ESTADO],
            contenido = p[CONTENIDO],
            ocultarPoseidos = p[OCULTAR_POSEIDOS] ?: false,
            soloHoy = p[SOLO_HOY] ?: false,
            ocultarLimitados = p[OCULTAR_LIMITADOS] ?: false,
        )
    }.getOrDefault(Filtro())

    suspend fun guardar(ctx: Context, f: Filtro) {
        runCatching {
            ctx.ajustes.edit { p ->
                if (f.estado != null) p[ESTADO] = f.estado else p.remove(ESTADO)
                if (f.contenido != null) p[CONTENIDO] = f.contenido else p.remove(CONTENIDO)
                p[OCULTAR_POSEIDOS] = f.ocultarPoseidos
                p[SOLO_HOY] = f.soloHoy
                p[OCULTAR_LIMITADOS] = f.ocultarLimitados
            }
        }
    }
}
