package com.mparmol.removedsteamgames

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.mparmol.removedsteamgames.ui.Pantalla
import com.mparmol.removedsteamgames.ui.Tema

class MainActivity : ComponentActivity() {

    private val pedirNotificaciones = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    /**
     * Evento que pide abrir una notificacion. MensajeriaService ya lo mandaba en el
     * intent, pero nadie lo leia: tocar un aviso abria la lista y habia que buscarlo.
     */
    private var abrirId by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) pedirNotificaciones.launch(Manifest.permission.POST_NOTIFICATIONS)
        abrirId = intent?.getStringExtra("evento_id")

        setContent {
            Tema {
                Pantalla(abrirId) { abrirId = null }
            }
        }
    }

    // singleTop: con la app abierta, la notificacion llega aqui y no a onCreate
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("evento_id")?.let { abrirId = it }
    }
}
