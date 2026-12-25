package com.reyansh.musify;

import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class PhoneDownloads {
    static final String WEB_CONTENT = "https://localhost/_capacitor_content_";
    static final long MAX_BYTES = 96L * 1024 * 1024;
    private final Context context;
    private final DownloadManager manager;
    private final SharedPreferences records;

    PhoneDownloads(Context context) {
        this.context = context.getApplicationContext();
        manager = context.getSystemService(DownloadManager.class);
        records = context.getSharedPreferences("phone_downloads", Context.MODE_PRIVATE);
    }

    private JSONArray read(String owner) throws Exception {
        return new JSONArray(records.getString(owner, "[]"));
    }

    private void save(String owner, JSONArray rows) throws IOException {
        if (!records.edit().putString(owner, rows.toString()).commit()) throw new IOException("Could not record the download.");
    }

    private JSONObject row(JSONArray rows, String id) throws Exception {
        for (int i = 0; i < rows.length(); i++) {
            JSONObject item = rows.getJSONObject(i);
            if (item.getString("audiusId").equals(id)) return item;
        }
        return null;
    }

    void start(String owner, String id) throws Exception {
        if (Build.VERSION.SDK_INT < 29) throw new IOException("Download to Phone requires Android 10 or later.");
        if (!id.matches("[A-Za-z0-9]{3,32}")) throw new IOException("This recording has no authorized download.");
        JSONArray rows = read(owner);
        JSONObject item = row(rows, id);
        if (item != null && item.optString("state").equals("complete") && exists(item.optString("uri"))) {
            throw new IOException("This recording is already in Downloads.");
        }
        if (item != null && item.optLong("job", -1) >= 0) throw new IOException("This download is already queued.");
        if (item == null && rows.length() >= 250) throw new IOException("Remove a download before adding another.");
        JSONObject recording = authorizedTrack(id);
        if (context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) == null ||
            context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS).getUsableSpace() < 8L * 1024 * 1024) {
            throw new IOException("There is not enough space to start this download.");
        }
        if (item == null) { item = new JSONObject().put("audiusId", id); rows.put(item); }
        item.put("name", clean(recording.optString("title"), "Track"));
        item.put("artist", clean(recording.getJSONObject("user").optString("name"), "Artist"));
        String temporary = "musify-" + java.util.UUID.randomUUID() + ".part";
        DownloadManager.Request request = new DownloadManager.Request(
            Uri.parse("https://api.audius.co/v1/tracks/" + id + "/download?app_name=Musify"))
            .setTitle(item.getString("name")).setDescription("Authorized Audius download")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, temporary);
        long job = manager.enqueue(request);
        item.remove("uri");
        item.put("job", job).put("temporary", temporary).put("state", "queued")
            .put("bytes", 0).put("total", -1).remove("error");
        try { save(owner, rows); }
        catch (Exception failure) { manager.remove(job); throw failure; }
    }

    // Recheck the artist's policy at download time. The stream URL and the renderer's metadata
    // cannot authorize a download. The provider's official endpoint still enforces access.
    private static JSONObject authorizedTrack(String id) throws Exception {
        HttpURLConnection c = (HttpURLConnection)new URL("https://api.audius.co/v1/tracks/" + id + "?app_name=Musify").openConnection();
        try {
            c.setConnectTimeout(6000);
            c.setReadTimeout(6000);
            c.setInstanceFollowRedirects(false);
            int status = c.getResponseCode();
            if (status != 200) throw new IOException("Audius download permissions could not be verified (HTTP " + status + ").");
            byte[] buffer = new byte[8192];
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            try (InputStream input = c.getInputStream()) {
                for (int n; (n = input.read(buffer)) != -1;) {
                    if (bytes.size() + n > 512 * 1024) throw new IOException("Audius returned an oversized response.");
                    bytes.write(buffer, 0, n);
                }
            }
            JSONObject t = new JSONObject(bytes.toString("UTF-8")).getJSONObject("data");
            Object gate = t.opt("download_conditions");
            if (!id.equals(t.optString("id")) || !Boolean.TRUE.equals(t.opt("is_downloadable"))
                || t.optBoolean("is_unlisted") || t.optBoolean("is_delete") || t.optBoolean("is_deleted")
                || !t.optBoolean("is_available", true)
                || gate != null && gate != JSONObject.NULL && (!(gate instanceof JSONObject) || ((JSONObject)gate).length() > 0)) {
                throw new IOException("The artist has not enabled an unrestricted download for this Audius recording.");
            }
            return t;
        } finally { c.disconnect(); }
    }

    JSONArray list(String owner) throws Exception {
        JSONArray rows = read(owner);
        for (int i = 0; i < rows.length(); i++) {
            JSONObject item = rows.getJSONObject(i);
            long job = item.optLong("job", -1);
            if (job >= 0) update(owner, rows, item, job);
            else if (item.optString("state").equals("complete") && !exists(item.optString("uri"))) {
                item.remove("uri"); fail(item, "The downloaded file was removed from this phone.");
                save(owner, rows);
            }
        }
        return rows;
    }

    private void update(String owner, JSONArray rows, JSONObject item, long job) throws Exception {
        try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(job))) {
            if (cursor == null || !cursor.moveToFirst()) fail(item, "Android no longer has this download.");
            else {
                long bytes = column(cursor, DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
                long total = column(cursor, DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
                int status = (int)column(cursor, DownloadManager.COLUMN_STATUS);
                int reason = (int)column(cursor, DownloadManager.COLUMN_REASON);
                item.put("bytes", bytes).put("total", total);
                if (bytes > MAX_BYTES || total > MAX_BYTES) fail(item, "The audio exceeds the 96 MB download limit.");
                else if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    try { publish(owner, rows, item); }
                    catch (Exception failure) { fail(item, "Could not save the audio. Check available space and try again."); }
                } else if (status == DownloadManager.STATUS_FAILED) fail(item, reason == DownloadManager.ERROR_INSUFFICIENT_SPACE
                    ? "There is not enough storage." : "Android download failed (code " + reason + "). Try again.");
                else if (status == DownloadManager.STATUS_PAUSED) item.put("state", "waiting");
                else item.put("state", status == DownloadManager.STATUS_RUNNING ? "downloading" : "queued");
            }
        }
        if (item.optLong("job", -1) < 0) {
            save(owner, rows);
            manager.remove(job);
        }
    }

    private void publish(String owner, JSONArray rows, JSONObject item) throws Exception {
        File file = new File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), item.getString("temporary"));
        if (!file.isFile() || file.length() <= 0 || file.length() > MAX_BYTES) throw new IOException("Invalid audio file.");
        MediaMetadataRetriever meta = new MediaMetadataRetriever();
        String mime, extension;
        try {
            meta.setDataSource(file.getAbsolutePath());
            if (!"yes".equals(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))
                || "yes".equals(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO))) throw new IOException("Audio decoding failed.");
            mime = meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE);
            extension = switch (mime == null ? "" : mime) {
                case "audio/mpeg", "audio/mp3" -> "mp3";
                case "audio/wav", "audio/x-wav", "audio/wave" -> "wav";
                case "audio/mp4", "audio/x-m4a" -> "m4a";
                case "audio/aac" -> "aac";
                case "audio/flac", "audio/x-flac" -> "flac";
                case "audio/ogg", "application/ogg" -> "ogg";
                case "audio/opus" -> "opus";
                case "audio/webm" -> "webm";
                default -> throw new IOException("Unsupported audio format.");
            };
            item.put("duration_ms", Long.parseLong(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)));
        } finally { meta.release(); }
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, item.getString("name") + " - " + item.getString("artist") + "." + extension);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Musify/");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        if (item.has("pending")) context.getContentResolver().delete(Uri.parse(item.getString("pending")), null, null);
        Uri uri = context.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Downloads folder unavailable.");
        try {
            item.put("pending", uri.toString());
            save(owner, rows);
            try (InputStream input = new java.io.FileInputStream(file);
                 OutputStream output = context.getContentResolver().openOutputStream(uri, "w")) {
                if (output == null) throw new IOException("Downloads folder unavailable.");
                byte[] buffer = new byte[65536];
                for (int n; (n = input.read(buffer)) != -1;) output.write(buffer, 0, n);
            }
            ContentValues complete = new ContentValues();
            complete.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (context.getContentResolver().update(uri, complete, null, null) != 1) throw new IOException("Could not publish file.");
            item.put("uri", uri.toString()).put("state", "complete").put("job", -1)
                .put("bytes", file.length()).put("total", file.length());
            item.remove("pending"); item.remove("temporary");
            save(owner, rows);
        } catch (Exception failure) {
            context.getContentResolver().delete(uri, null, null);
            item.remove("pending"); item.remove("uri"); throw failure;
        }
    }

    void remove(String owner, String id, boolean cancel) throws Exception {
        JSONArray rows = read(owner);
        JSONObject item = row(rows, id);
        if (item == null) return;
        long job = item.optLong("job", -1);
        if (cancel && job < 0) return;
        if (job >= 0) manager.remove(job);
        String uri = item.optString("uri");
        if (item.optString("state").equals("complete") && exists(uri)) {
            if (context.getContentResolver().delete(Uri.parse(uri), null, null) != 1) throw new IOException("Could not remove the file.");
        }
        if (item.has("pending")) context.getContentResolver().delete(Uri.parse(item.getString("pending")), null, null);
        if (cancel) { item.put("state", "cancelled").put("job", -1); item.remove("temporary"); item.remove("pending"); }
        else for (int i = 0; i < rows.length(); i++) if (rows.get(i) == item) { rows.remove(i); break; }
        save(owner, rows);
    }

    String ownedUri(String owner, String webUrl) {
        if (!webUrl.startsWith(WEB_CONTENT + "/")) return null;
        String uri = "content:/" + webUrl.substring(WEB_CONTENT.length());
        try {
            JSONArray rows = read(owner);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject item = rows.getJSONObject(i);
                if (item.optString("state").equals("complete") && uri.equals(item.optString("uri")) && exists(uri)) return uri;
            }
        } catch (Exception ignored) {}
        return null;
    }

    private boolean exists(String uri) {
        if (!uri.startsWith("content://media/")) return false;
        try (android.os.ParcelFileDescriptor file = context.getContentResolver().openFileDescriptor(Uri.parse(uri), "r")) {
            return file != null && file.getStatSize() > 0;
        } catch (Exception ignored) { return false; }
    }

    private static long column(Cursor c, String name) { return c.getLong(c.getColumnIndexOrThrow(name)); }
    private static void fail(JSONObject item, String error) throws Exception {
        item.put("state", "failed").put("job", -1).put("error", error);
        item.remove("temporary");
    }
    private static String clean(String raw, String fallback) {
        String value = raw.replaceAll("[\\p{Cc}\\p{Cf}<>:\"/\\\\|?*]", "_").trim().replaceAll("^\\.+|[. ]+$", "");
        if (value.length() > 80) value = value.substring(0, 80);
        return value.isEmpty() ? fallback : value;
    }
}
