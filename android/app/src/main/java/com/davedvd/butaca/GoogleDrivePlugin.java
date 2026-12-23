package com.davedvd.butaca;

import android.app.Activity;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/**
 * Permiso para guardar la copia de Butaca en el Drive del usuario (ver src/drive.js).
 *
 * Aquí solo se pide el permiso y se obtiene la llave temporal; subir y bajar la copia
 * se hace desde JavaScript. El permiso es `drive.file`: Butaca solo ve los archivos que
 * crea ella, nada más del Drive. La primera vez Android enseña la ventana de Google;
 * después `authorize` devuelve la llave sin preguntar.
 *
 * No hay ninguna clave en el código: Google reconoce la app por su nombre de paquete y
 * su firma, dados de alta en Google Cloud (ANDROID.md, «Copia en Google Drive»).
 */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {

    private static final String DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting; // la llamada que espera a que el usuario decida

    @Override
    public void load() {
        consent = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    /** interactive=false: nunca abre ventanas; si hiciera falta permiso, needsConsent. */
    @PluginMethod
    public void authorize(PluginCall call) {
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(DRIVE_FILE)))
            .build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener((result) -> {
                if (!result.hasResolution()) {
                    deliver(call, result);
                } else if (!interactive || result.getPendingIntent() == null) {
                    JSObject out = new JSObject();
                    out.put("needsConsent", true);
                    call.resolve(out);
                } else {
                    if (waiting != null) waiting.reject("Sustituida por otra petición", "cancelled");
                    waiting = call;
                    try {
                        consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                    } catch (Exception e) {
                        waiting = null;
                        call.reject(e.getMessage(), "error", e);
                    }
                }
            })
            .addOnFailureListener((e) -> fail(call, e));
    }

    private void onConsent(ActivityResult result) {
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return; // Android cerró la app mientras tanto: se vuelve a tocar
        try {
            // si algo fue mal, el motivo viene en el Intent aunque el resultado sea «cancelado»
            if (result.getData() == null) {
                call.reject("Permiso no concedido", "cancelled");
                return;
            }
            deliver(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()));
        } catch (ApiException e) {
            if (result.getResultCode() == Activity.RESULT_CANCELED && e.getStatusCode() == CommonStatusCodes.CANCELED) {
                call.reject("Permiso no concedido", "cancelled");
            } else {
                fail(call, e);
            }
        }
    }

    private void deliver(PluginCall call, AuthorizationResult result) {
        // en la ventana de Google se puede dejar sin marcar la casilla de Drive
        if (result.getAccessToken() == null || !result.getGrantedScopes().contains(DRIVE_FILE)) {
            call.reject("Permiso no concedido", "cancelled");
            return;
        }
        JSObject out = new JSObject();
        out.put("token", result.getAccessToken());
        out.put("device", deviceName());
        call.resolve(out);
    }

    /** Google rechazó la llave (caducada o permiso retirado): que no la reutilice. */
    @PluginMethod
    public void clearToken(PluginCall call) {
        String token = call.getString("token");
        if (token == null) {
            call.resolve();
            return;
        }
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(token).build())
            .addOnCompleteListener((task) -> call.resolve());
    }

    private void fail(PluginCall call, Exception e) {
        String code = "error";
        if (e instanceof ApiException) {
            int status = ((ApiException) e).getStatusCode();
            if (status == CommonStatusCodes.NETWORK_ERROR) code = "network";
            else if (status == CommonStatusCodes.CANCELED) code = "cancelled";
            else if (status == CommonStatusCodes.DEVELOPER_ERROR) code = "config"; // falta el alta en Google Cloud
        }
        call.reject(e.getMessage(), code, e);
    }

    /** El nombre que el usuario ve en Ajustes («Xiaomi Pad 6»), para distinguir sus copias. */
    private String deviceName() {
        String name = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
            name = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        }
        return name == null || name.trim().isEmpty() ? Build.MODEL : name.trim();
    }
}
