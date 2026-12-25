package com.reyansh.musify;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.app.Activity;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "MusifyNative")
public class MusifyNativePlugin extends Plugin {
    private static final ExecutorService STORAGE = Executors.newSingleThreadExecutor();
    private static final long FILE_LIMIT = 96L * 1024 * 1024;
    private static final long LIBRARY_LIMIT = 512L * 1024 * 1024;
    private static final ExecutorService METADATA = new java.util.concurrent.ThreadPoolExecutor(
        8, 8, 20, java.util.concurrent.TimeUnit.SECONDS, new java.util.concurrent.ArrayBlockingQueue<>(16));
    static { ((java.util.concurrent.ThreadPoolExecutor) METADATA).allowCoreThreadTimeOut(true); }
    private final java.util.concurrent.ConcurrentHashMap<String, PublicRequest> publicRequests = new java.util.concurrent.ConcurrentHashMap<>();
    private volatile String owner = "guest";
    private volatile boolean localReady;

    private static final class PublicRequest {
        volatile java.net.HttpURLConnection connection;
        volatile boolean cancelled;
        void cancel() {
            cancelled = true;
            if (connection != null) connection.disconnect();
        }
    }

    private static String scope(String value) {
        if (!value.matches("guest|[a-zA-Z0-9._@+-]{1,180}") || value.equals(".") || value.equals(".."))
            throw new IllegalArgumentException("Invalid account scope");
        return value;
    }

    @PluginMethod public void initialize(PluginCall call) {
        try {
            owner = scope(call.getString("owner", "guest"));
        } catch (IllegalArgumentException error) {
            call.reject(error.getMessage());
            return;
        }
        STORAGE.execute(() -> {
            try {
                LocalStore.get(getContext()).verify();
                localReady = true;
                call.resolve(new JSObject().put("ready", true));
            } catch (RuntimeException error) {
                localReady = false;
                call.reject("Local storage could not be opened", error);
            }
        });
    }

    @PluginMethod public void health(PluginCall call) {
        STORAGE.execute(() -> {
            String storage = "Not started";
            if (localReady) {
                try {
                    LocalStore.get(getContext()).verify();
                    storage = "Ready";
                } catch (RuntimeException failure) { storage = "Database unavailable"; }
            }
            android.net.ConnectivityManager manager = (android.net.ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities capabilities = manager.getNetworkCapabilities(manager.getActiveNetwork());
            String network = capabilities == null ? "Offline" :
                capabilities.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) ? "Internet validated" : "Network not validated";
            JSObject result = new JSObject().put("storage", storage).put("network", network)
                .put("mediaService", MusifyPlaybackService.active != null).put("applicationId", getContext().getPackageName());
            try {
                android.content.pm.PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                result.put("version", info.versionName).put("build", info.versionCode);
            } catch (android.content.pm.PackageManager.NameNotFoundException ignored) { }
            call.resolve(result);
        });
    }

    @PluginMethod public void localRead(PluginCall call) { localEntry(call, false); }
    @PluginMethod public void localWrite(PluginCall call) { localEntry(call, true); }

    private void localEntry(PluginCall call, boolean write) {
        if (!localReady) { call.reject("Local library is not ready"); return; }
        String bucket = call.getString("bucket", "");
        String key = call.getString("key", "");
        String value = call.getString("value");
        String account = owner;
        if (!(bucket.equals("library") || bucket.equals("search") || bucket.equals("lyrics")) ||
            key.isEmpty() || key.length() > 640 || (bucket.equals("library") && !key.equals("state")) ||
            (value != null && value.length() > (bucket.equals("library") ? 4_000_000 : 96_000))) {
            call.reject("Invalid local storage request");
            return;
        }
        STORAGE.execute(() -> {
            try {
                LocalStore store = LocalStore.get(getContext());
                if (write) {
                    long ttl = bucket.equals("library") ? 0 : bucket.equals("search") ? 86400000L : 7 * 86400000L;
                    store.put(account, bucket, key, value, ttl);
                    call.resolve();
                } else call.resolve(new JSObject().put("value", store.get(account, bucket, key)));
            } catch (RuntimeException error) { call.reject("Local storage unavailable", error); }
        });
    }

    @PluginMethod public void phoneDownload(PluginCall call) {
        String account = owner;
        String id = call.getString("audiusId", "");
        String action = call.getString("action", "");
        STORAGE.execute(() -> {
            try {
                PhoneDownloads downloads = new PhoneDownloads(getContext());
                switch (action) {
                    case "start" -> downloads.start(account, id);
                    case "cancel", "remove" -> downloads.remove(account, id, action.equals("cancel"));
                    case "list" -> { call.resolve(new JSObject().put("items", downloads.list(account))); return; }
                    default -> { call.reject("Invalid download action"); return; }
                }
                call.resolve();
            } catch (java.net.SocketTimeoutException error) { call.reject("Audius did not respond. Check your connection and try again."); }
            catch (java.io.IOException error) {
                call.reject(error.getClass() == java.io.IOException.class ? error.getMessage() : "Download storage is unavailable.");
            } catch (Exception error) { call.reject("Download could not be updated. Try again."); }
        });
    }

    @PluginMethod public void pickAudio(PluginCall call) {
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType("audio/*");
        startActivityForResult(call, picker, "audioPicked");
    }

    private JSObject islandState() {
        android.content.SharedPreferences prefs=getContext().getSharedPreferences(IslandService.STORE,0);
        return new JSObject().put("enabled",prefs.getBoolean("enabled",false))
            .put("allowed",android.provider.Settings.canDrawOverlays(getContext()))
            .put("x",prefs.getInt("x",50)).put("y",IslandService.verticalPosition(prefs))
            .put("width",prefs.getInt("width",100)).put("height",prefs.getInt("height",100));
    }
    @PluginMethod public void getIsland(PluginCall call) { call.resolve(islandState()); }
    @PluginMethod public void setIsland(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.content.SharedPreferences.Editor editor=getContext().getSharedPreferences(IslandService.STORE,0).edit();
            Boolean enabled=call.getBoolean("enabled");
            if(enabled!=null) editor.putBoolean("enabled",enabled);
            Double y=call.getDouble("y");
            if(y!=null) {
                if(!Double.isFinite(y)||y<0||y>100) {call.reject("Invalid notch geometry");return;}
                editor.putFloat("yPercent",y.floatValue());
            }
            for(String key:new String[]{"x","width","height"}) {
                Integer n=call.getInt(key);
                if(n==null) continue;
                boolean position=key.equals("x");
                if(n<(position?0:75)||n>(position?100:150)) {call.reject("Invalid notch geometry");return;}
                editor.putInt(key,n);
            }
            editor.apply();
            try {
                if(Boolean.TRUE.equals(enabled) && !android.provider.Settings.canDrawOverlays(getContext())) {
                    Intent permission=new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,Uri.parse("package:"+getContext().getPackageName()));
                    getActivity().startActivity(permission);
                } else IslandService.sync(getContext());
                call.resolve(islandState());
            } catch(RuntimeException error) { call.reject("Android could not change the floating notch setting",error); }
        });
    }

    @ActivityCallback private void audioPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null ||
            result.getData().getData() == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        Uri uri = result.getData().getData();
        String account = owner;
        STORAGE.execute(() -> {
            File target = null;
            try {
                File folder = new File(getContext().getFilesDir(), "offline/" + account);
                if (!folder.isDirectory() && !folder.mkdirs()) throw new IllegalStateException("Offline folder unavailable");
                long available = LIBRARY_LIMIT;
                File[] files = folder.listFiles();
                if (files != null) for (File file : files) available -= file.length();
                long limit = Math.min(available, FILE_LIMIT);
                String name = "Local audio";
                try (android.database.Cursor info = getContext().getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (info != null && info.moveToFirst() && info.getString(0) != null) name = info.getString(0);
                }
                String id = UUID.randomUUID().toString();
                String mime = getContext().getContentResolver().getType(uri);
                String extension = mime == null ? null : android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                if (extension == null || !extension.matches("[a-zA-Z0-9]{1,8}")) extension = "audio";
                String relativePath = "offline/" + account + "/" + id + "." + extension;
                target = new File(getContext().getFilesDir(), relativePath);
                try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                     FileOutputStream output = new FileOutputStream(target)) {
                    byte[] buffer = new byte[64 * 1024];
                    long size = 0;
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        size += count;
                        if (size > limit) throw new IllegalArgumentException("Offline space limit reached, or file exceeds 96 MB");
                        output.write(buffer, 0, count);
                    }
                    if (size == 0) throw new IllegalArgumentException("This audio file is empty");
                }
                if (!account.equals(owner)) throw new IllegalStateException("Account changed");
                JSObject track = new JSObject().put("id", "offline:" + id).put("offlinePath", relativePath)
                    .put("name", name.substring(0, Math.min(name.length(), 300))).put("source", "offline");
                android.media.MediaMetadataRetriever metadata = new android.media.MediaMetadataRetriever();
                try {
                    metadata.setDataSource(target.getAbsolutePath());
                    if (!"yes".equals(metadata.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)))
                        throw new IllegalArgumentException("This file does not contain a supported audio track");
                    String title = metadata.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_TITLE);
                    String artist = metadata.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ARTIST);
                    String duration = metadata.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
                    if (title != null && !title.trim().isEmpty()) track.put("name", title.substring(0, Math.min(title.length(), 300)));
                    if (artist != null) track.put("artist", artist.substring(0, Math.min(artist.length(), 200)));
                    if (duration != null) track.put("duration_ms", Long.parseLong(duration));
                } finally { metadata.release(); }
                call.resolve(track);
            } catch (Exception error) {
                if (target != null) target.delete();
                call.reject(error instanceof IllegalArgumentException ? error.getMessage() : "Could not copy this audio file", error);
            }
        });
    }

    // Only public provider resources, with no cookie jar, credentials, or redirects.
    @PluginMethod public void publicMetadata(PluginCall call) {
        String url = call.getString("url", "");
        URI uri;
        try {
            uri = URI.create(url);
            String host = uri.getHost(), path = uri.getPath();
            boolean allowed = ("open.spotify.com".equals(host) && (path.matches("/embed/(playlist|album|track)/[A-Za-z0-9]{22}") || path.equals("/oembed"))) ||
                ("lrclib.net".equals(host) && ("/api/get".equals(path) || "/api/search".equals(path))) ||
                ("api.lyrics.ovh".equals(host) && path.startsWith("/v1/")) ||
                ("api.audius.co".equals(host) && ("/v1/tracks/search".equals(path) || "/v1/users/search".equals(path) ||
                    path.matches("/v1/users/[A-Za-z0-9]{3,32}/tracks")));
            if (url.length() > 2048 || !"https".equals(uri.getScheme()) || uri.getUserInfo() != null ||
                uri.getPort() != -1 || uri.getFragment() != null || !allowed) throw new IllegalArgumentException();
        } catch (Exception error) {
            call.reject("Invalid public metadata source");
            return;
        }
        String id = call.getString("id", "");
        PublicRequest request = new PublicRequest();
        if (!id.matches("[a-f0-9-]{36}") || publicRequests.putIfAbsent(id, request) != null) {
            call.reject("Invalid metadata request ID");
            return;
        }
        try { METADATA.execute(() -> {
            try { fetchMetadata(call, uri, request); }
            finally { publicRequests.remove(id, request); }
        }); }
        catch (java.util.concurrent.RejectedExecutionException busy) {
            publicRequests.remove(id, request);
            call.reject("Public metadata provider is busy", "SEARCH_BUSY");
        }
    }

    @PluginMethod public void cancelPublicMetadata(PluginCall call) {
        PublicRequest request = publicRequests.get(call.getString("id", ""));
        if (request != null) request.cancel();
        call.resolve();
    }

    private void fetchMetadata(PluginCall call, URI uri, PublicRequest request) {
        java.net.HttpURLConnection connection = null;
        try {
            connection = (java.net.HttpURLConnection) uri.toURL().openConnection();
            request.connection = connection;
            if (request.cancelled) { call.reject("Metadata request cancelled", "CANCELLED"); return; }
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(5000);
            connection.setRequestProperty("User-Agent", "Musify/1.0 (Android)");
            connection.setUseCaches(false);
            int status = connection.getResponseCode();
            String body = "";
            if (status >= 200 && status < 300) {
                int limit = "open.spotify.com".equals(uri.getHost()) && uri.getPath().startsWith("/embed/") ? 5*1024*1024 : 2*1024*1024;
                long deadline = android.os.SystemClock.elapsedRealtime() + 12000;
                try (InputStream input = connection.getInputStream(); java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream()) {
                    byte[] bytes = new byte[8192];
                    int count;
                    while ((count = input.read(bytes)) != -1) {
                        if (output.size() + count > limit || android.os.SystemClock.elapsedRealtime() > deadline)
                            throw new IllegalStateException("Provider response exceeded its limit");
                        output.write(bytes, 0, count);
                    }
                    body = output.toString("UTF-8");
                }
            }
            call.resolve(new JSObject().put("status", status).put("body", body));
        } catch (Exception error) {
            if (request.cancelled) call.reject("Metadata request cancelled", "CANCELLED");
            else if (error instanceof java.net.SocketTimeoutException) call.reject("The music provider timed out", "SEARCH_TIMEOUT");
            else if (error instanceof javax.net.ssl.SSLException) call.reject("The music provider TLS connection failed", "SEARCH_TLS");
            else if (error instanceof java.net.UnknownHostException) call.reject("The music provider DNS lookup failed", "SEARCH_DNS");
            else call.reject("Public metadata provider unavailable", "SEARCH_UPSTREAM");
        }
        finally { if (connection != null) connection.disconnect(); }
    }
    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (!store.containsAlias("musify.tokens")) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("musify.tokens", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()); generator.generateKey();
        }
        return (SecretKey) store.getKey("musify.tokens", null);
    }
    private SharedPreferences vault() { return getContext().getSharedPreferences("musify.vault", Context.MODE_PRIVATE); }
    private String validKey(PluginCall call) {
        String name = call.getString("key", "");
        if (!name.equals("session") && !name.equals("oauth")) throw new IllegalArgumentException("Invalid storage key");
        return name;
    }
    @PluginMethod public void secureSet(PluginCall call) {
        try {
            String name = validKey(call), value = call.getString("value");
            if (value == null) { vault().edit().remove(name).commit(); call.resolve(); return; }
            if (value.length() > 2000000) throw new IllegalArgumentException("Value too large");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
            String encoded = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            if (!vault().edit().putString(name, encoded).commit()) throw new Exception("Storage unavailable");
            call.resolve();
        } catch (Exception error) { call.reject("Could not encrypt credentials", error); }
    }
    @PluginMethod public void secureGet(PluginCall call) {
        try {
            String value = vault().getString(validKey(call), null); JSObject result = new JSObject();
            if (value != null) {
                String[] parts = value.split("\\."); Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                result.put("value", new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            }
            call.resolve(result);
        } catch (Exception error) { call.reject("Could not decrypt credentials. Sign in again.", error); }
    }
    @PluginMethod public void play(PluginCall call) {
        String url = call.getString("url", "");
        url = backgroundAudioUrl(url);
        if (url == null) { call.reject("This source cannot play in the background"); return; }
        Intent intent = new Intent(getContext(), MusifyPlaybackService.class);
        intent.setAction("PLAY"); intent.putExtra("url", url); intent.putExtra("title", call.getString("title", ""));
        intent.putExtra("artist", call.getString("artist", "")); intent.putExtra("artwork", call.getString("artwork", ""));
        intent.putExtra("position", call.getDouble("position", 0.0).longValue()); intent.putExtra("volume", call.getDouble("volume", 1.0).floatValue());
        intent.putExtra("sleepUntil", call.getDouble("sleepUntil", 0.0).longValue()); intent.putExtra("sleepEndOfTrack", call.getBoolean("sleepEndOfTrack", false));
        com.getcapacitor.JSArray queue = call.getArray("queue", new com.getcapacitor.JSArray());
        try {
            if (queue.length() > 5) throw new IllegalArgumentException();
            for (int i = 0; i < queue.length(); i++) {
                org.json.JSONObject track = queue.getJSONObject(i);
                String item = backgroundAudioUrl(track.getString("url"));
                if (item == null) throw new IllegalArgumentException();
                track.put("url", item);
            }
        } catch (Exception error) { call.reject("Invalid background queue"); return; }
        intent.putExtra("queue", queue.toString());
        intent.putExtra("equalizer", call.getArray("equalizer", new com.getcapacitor.JSArray()).toString());
        intent.putExtra("rate", call.getDouble("rate", 1.0).floatValue());
        intent.putExtra("preservesPitch", call.getBoolean("preservesPitch", true));
        intent.putExtra("repeat", call.getBoolean("repeat", false));
        // MediaSessionService starts its foreground notification when playback begins.
        getActivity().runOnUiThread(() -> {
            try { getContext().startService(intent); call.resolve(); }
            catch (IllegalStateException error) { call.reject("Android could not start background playback", error); }
        });
    }
    private String backgroundAudioUrl(String value) {
        if (value.matches("https://api\\.audius\\.co/v1/tracks/[A-Za-z0-9]{3,32}/stream\\?app_name=Musify")) return value;
        if (value.startsWith(PhoneDownloads.WEB_CONTENT + "/")) return new PhoneDownloads(getContext()).ownedUri(owner, value);
        return localAudioUrl(value);
    }

    private String localAudioUrl(String value) {
        try {
            String prefix = "https://localhost/_capacitor_file_";
            if (!value.startsWith(prefix)) return null;
            File file = new File(Uri.decode(value.substring(prefix.length()))).getCanonicalFile();
            File directory = new File(getContext().getFilesDir(), "offline/" + owner).getCanonicalFile();
            if (!directory.equals(file.getParentFile()) || !file.isFile()) return null;
            return Uri.fromFile(file).toString();
        } catch (Exception error) { return null; }
    }
    @PluginMethod public void pause(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            if (MusifyPlaybackService.active != null) {
                result.put("hasItem", MusifyPlaybackService.active.player.getCurrentMediaItem() != null);
                result.put("position", MusifyPlaybackService.active.player.getCurrentPosition());
                result.put("wasPlaying", MusifyPlaybackService.active.player.getPlayWhenReady());
                result.put("index", MusifyPlaybackService.active.player.getCurrentMediaItemIndex());
                MusifyPlaybackService.active.player.pause();
                MusifyPlaybackService.active.player.stop();
                MusifyPlaybackService.active.stopSelf();
            }
            call.resolve(result);
        });
    }
    @PluginMethod public void stop(PluginCall call) { getContext().stopService(new Intent(getContext(), MusifyPlaybackService.class)); call.resolve(); }
}
