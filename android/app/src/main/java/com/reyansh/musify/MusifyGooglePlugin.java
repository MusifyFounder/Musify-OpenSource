package com.reyansh.musify;

import android.os.CancellationSignal;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

@CapacitorPlugin(name = "MusifyGoogle")
public class MusifyGooglePlugin extends Plugin {
    private CancellationSignal pending;

    @PluginMethod public void signIn(PluginCall call) {
        String client = call.getString("clientId", "");
        String nonce = call.getString("nonce", "");
        if (!client.matches("[A-Za-z0-9-]{10,120}\\.apps\\.googleusercontent\\.com") ||
            !nonce.matches("[A-Za-z0-9_-]{32,128}")) {
            call.reject("Invalid Android Google configuration", "GOOGLE_CONFIG");
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (pending != null) { call.reject("Google Sign-In is already open", "GOOGLE_BUSY"); return; }
            pending = new CancellationSignal();
            try {
                GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(new GetSignInWithGoogleOption.Builder(client).setNonce(nonce).build()).build();
                CredentialManager.create(getContext()).getCredentialAsync(getActivity(), request, pending, getActivity()::runOnUiThread,
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override public void onResult(GetCredentialResponse response) {
                            pending = null;
                            try {
                                if (!(response.getCredential() instanceof CustomCredential credential) ||
                                    !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                                    call.reject("Google returned an unsupported credential", "GOOGLE_CREDENTIAL");
                                    return;
                                }
                                String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                                call.resolve(new JSObject().put("idToken", token));
                            } catch (Exception invalid) { call.reject("Google returned an invalid credential", "GOOGLE_CREDENTIAL"); }
                        }
                        @Override public void onError(GetCredentialException failure) {
                            pending = null;
                            if (failure instanceof GetCredentialCancellationException) call.reject("Google Sign-In was cancelled", "GOOGLE_CANCELLED");
                            else if (failure instanceof NoCredentialException) call.reject("No Google account is available on this device", "GOOGLE_NO_ACCOUNT");
                            else if (failure instanceof GetCredentialProviderConfigurationException) call.reject("Google Play services are required for Google Sign-In", "GOOGLE_PROVIDER");
                            else call.reject("Google Sign-In could not start. Check Google Play services and the registered Android client.", "GOOGLE_SIGN_IN");
                        }
                    });
            } catch (RuntimeException failure) {
                pending = null;
                call.reject("Android could not open Google Sign-In", "GOOGLE_CONFIG");
            }
        });
    }

    @PluginMethod public void clear(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending != null) pending.cancel();
            CredentialManager.create(getContext()).clearCredentialStateAsync(new ClearCredentialStateRequest(), null,
                getActivity()::runOnUiThread, new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override public void onResult(Void result) { call.resolve(); }
                    @Override public void onError(ClearCredentialException failure) { call.reject("Android could not clear provider state", "GOOGLE_CLEAR"); }
                });
        });
    }
}
