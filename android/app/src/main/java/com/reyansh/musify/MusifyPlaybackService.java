package com.reyansh.musify;

import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

@UnstableApi
public class MusifyPlaybackService extends MediaSessionService {
    static MusifyPlaybackService active;
    ExoPlayer player;
    private MediaSession session;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private final PlaybackEqualizer equalizer = new PlaybackEqualizer();
    private final Runnable sleep = () -> player.pause();
    @Override public void onCreate() {
        super.onCreate(); active = this;
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this) {
            @Override protected AudioSink buildAudioSink(android.content.Context context, boolean floatOutput, boolean playbackParameters) {
                return new DefaultAudioSink.Builder(context)
                    .setAudioProcessors(new AudioProcessor[]{equalizer})
                    .setEnableFloatOutput(false)
                    .setEnableAudioOutputPlaybackParameters(false)
                    .build();
            }
        };
        player = new ExoPlayer.Builder(this, renderers).build();
        player.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true);
        player.setHandleAudioBecomingNoisy(true);
        player.setWakeMode(C.WAKE_MODE_LOCAL);
        player.addListener(new Player.Listener() {
            @Override public void onEvents(Player p,Player.Events events) { IslandService.playbackChanged(); }
            @Override public void onPlaybackStateChanged(int state) { if (state == Player.STATE_ENDED) player.pause(); }
        });
        Intent launch = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session = new MediaSession.Builder(this, player).setSessionActivity(android.app.PendingIntent.getActivity(
            this, 0, launch, android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE)).build();
    }
    @Override public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent != null && "PLAY".equals(intent.getAction())) {
            player.stop();
            double[] gains = new double[10];
            try {
                org.json.JSONArray selected = new org.json.JSONArray(intent.getStringExtra("equalizer"));
                for (int i = 0; i < gains.length; i++) gains[i] = Math.max(-12, Math.min(12, selected.optDouble(i, 0)));
            } catch (org.json.JSONException ignored) { /* Use flat EQ. */ }
            equalizer.setGains(gains);
            MediaMetadata.Builder metadata = new MediaMetadata.Builder().setTitle(intent.getStringExtra("title")).setArtist(intent.getStringExtra("artist"));
            String artwork = intent.getStringExtra("artwork"); if (artwork != null && artwork.startsWith("https://")) metadata.setArtworkUri(Uri.parse(artwork));
            player.setMediaItem(new MediaItem.Builder().setUri(intent.getStringExtra("url")).setMediaMetadata(metadata.build()).build(), intent.getLongExtra("position", 0));
            try {
                org.json.JSONArray queue = new org.json.JSONArray(intent.getStringExtra("queue"));
                for (int i = 0; i < queue.length(); i++) {
                    org.json.JSONObject track = queue.getJSONObject(i);
                    String url = track.optString("url");
                    if (!url.startsWith("file://") && !url.startsWith("content://media/") && !url.startsWith("https://api.audius.co/v1/tracks/")) continue;
                    MediaMetadata.Builder art = new MediaMetadata.Builder().setTitle(track.optString("name")).setArtist(track.optString("artist"));
                    if (track.optString("album_art").startsWith("https://")) art.setArtworkUri(Uri.parse(track.optString("album_art")));
                    player.addMediaItem(new MediaItem.Builder().setUri(url).setMediaMetadata(art.build()).build());
                }
            } catch (org.json.JSONException invalid) { /* Current track can still play. */ }
            player.setVolume(Math.max(0, Math.min(1, intent.getFloatExtra("volume", 1))));
            float rate = Math.max(.25f, Math.min(3f, intent.getFloatExtra("rate", 1)));
            player.setPlaybackParameters(new PlaybackParameters(rate, intent.getBooleanExtra("preservesPitch", true) ? 1 : rate));
            clock.removeCallbacks(sleep);
            long sleepUntil = intent.getLongExtra("sleepUntil", 0);
            if (sleepUntil > 0) clock.postDelayed(sleep, Math.max(0, sleepUntil - System.currentTimeMillis()));
            player.setPauseAtEndOfMediaItems(intent.getBooleanExtra("sleepEndOfTrack", false));
            player.setRepeatMode(intent.getBooleanExtra("repeat", false) && !intent.getBooleanExtra("sleepEndOfTrack", false)
                ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
            player.prepare(); player.play();
        }
        return super.onStartCommand(intent, flags, startId);
    }
    @Nullable @Override public MediaSession onGetSession(MediaSession.ControllerInfo info) { return session; }
    @Override public void onDestroy() { clock.removeCallbacksAndMessages(null); session.release(); player.release(); active = null; super.onDestroy(); }
    @Override public void onTaskRemoved(Intent rootIntent) { if (!player.isPlaying()) stopSelf(); }
}
