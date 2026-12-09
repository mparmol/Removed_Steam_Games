package com.mparmol.removedsteamgames.trabajo

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.mparmol.removedsteamgames.datos.Biblioteca
import com.mparmol.removedsteamgames.datos.Feed

/**
 * Descarga periodica del feed por si el push no llega, y de paso la biblioteca: lo
 * que compras en el PC tiene que verse como tuyo en el movil sin abrir Ajustes.
 */
class RefrescoWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        // la biblioteca no decide el reintento: sin sesion no hay nada que reintentar
        runCatching { Biblioteca.sincronizarSiToca(applicationContext) }
        return runCatching { Feed.descargar(applicationContext) }
            .fold({ Result.success() }, { Result.retry() })
    }
}
