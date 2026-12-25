package com.reyansh.musify;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    @Override public void onResume() {
        super.onResume(); IslandService.mainVisible=true; IslandService.sync(this);
    }
    @Override public void onStop() {
        super.onStop(); IslandService.mainVisible=false; IslandService.sync(this);
    }
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(MusifyNativePlugin.class);
        registerPlugin(MusifyGooglePlugin.class);
        super.onCreate(state);
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override public WebResourceResponse shouldInterceptRequest(WebView webView, WebResourceRequest request) {
                android.net.Uri url = request.getUrl();
                if (!"com.reyansh.musify".equals(url.getHost())) return super.shouldInterceptRequest(webView, request);
                if (!"https".equals(url.getScheme()) || url.getPort() != -1 || url.getUserInfo() != null ||
                        url.getQuery() != null || request.isForMainFrame() || !"GET".equals(request.getMethod())) return unavailable();
                try {
                    if ("/youtube-player/".equals(url.getPath())) {
                        String html = "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width\">" +
                            "<style>html,body,#player,iframe{margin:0;border:0;width:100%;height:100%;background:#000}</style>" +
                            "</head><body><div id=\"player\"></div><script src=\"bridge.js\"></script></body></html>";
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'unsafe-inline'; frame-src https://www.youtube.com; frame-ancestors https://localhost");
                        headers.put("Referrer-Policy", "strict-origin-when-cross-origin");
                        headers.put("Cache-Control", "no-store");
                        headers.put("X-Content-Type-Options", "nosniff");
                        return new WebResourceResponse("text/html", "UTF-8", 200, "OK", headers,
                            new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                    }
                    if ("/youtube-player/bridge.js".equals(url.getPath())) {
                        return new WebResourceResponse("text/javascript", "UTF-8", getAssets().open("public/android-player.js"));
                    }
                } catch (java.io.IOException error) {
                    android.util.Log.w("MusifyPlayer", "Bundled YouTube player is unavailable");
                }
                return unavailable();
            }
        });
    }

    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
