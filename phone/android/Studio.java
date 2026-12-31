package com.pokestudio.phone;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Poke Studio on a phone: one full-screen page, served by the studio on your own PC. The code from the PC holds its address and
 * the fingerprint of its key. Only a PC with that key is ever shown; anything else is refused, whatever its address.
 */
public class Studio extends Activity {
    private static final String SETUP = "file:///android_asset/setup.html";
    private static final int PICK = 7;
    private WebView web;
    private SharedPreferences store;
    private ValueCallback<Uri[]> picking;
    private boolean searching;
    private int run;
    private static String key;      // static, both: Android may start this screen again halfway, for example when it turns dark
    private android.widget.FrameLayout frame;
    private int[] edges = new int[4];
    private boolean keyboard;
    private boolean whole;
    private boolean room;
    private boolean light;
    private static boolean fresh;      // just paired: the room gets a clean start once it lets us in

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        store = getSharedPreferences("pc", MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(0xff20242c);
        frame = new android.widget.FrameLayout(this);
        frame.setBackgroundColor(0xff20242c);
        frame.addView(web);
        setContentView(frame);
        android.view.Window w = getWindow();
        w.setStatusBarColor(0);
        w.setNavigationBarColor(0);
        if (Build.VERSION.SDK_INT >= 29) {
            w.setNavigationBarContrastEnforced(false);
            w.setStatusBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= 28) {      // under the camera hole too
            android.view.WindowManager.LayoutParams p = w.getAttributes();
            p.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(p);
        }
        frame.setOnApplyWindowInsetsListener(new android.view.View.OnApplyWindowInsetsListener() {
            public android.view.WindowInsets onApplyWindowInsets(android.view.View v, android.view.WindowInsets i) {
                int[] e = {i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom(), i.getSystemWindowInsetLeft()};
                if (Build.VERSION.SDK_INT >= 28 && i.getDisplayCutout() != null) {
                    android.view.DisplayCutout c = i.getDisplayCutout();
                    int[] h = {c.getSafeInsetTop(), c.getSafeInsetRight(), c.getSafeInsetBottom(), c.getSafeInsetLeft()};
                    for (int k = 0; k < 4; k++) {
                        e[k] = Math.max(e[k], h[k]);
                    }
                }
                edges = e;
                keyboard = i.getSystemWindowInsetBottom() > i.getStableInsetBottom() + 80 * getResources().getDisplayMetrics().density;
                place();
                return i.consumeSystemWindowInsets();
            }
        });
        show();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " PokeStudio/APPVERSION (" + Build.MODEL.replaceAll("[^\\w .-]", "") + ")");
        CookieManager.getInstance().setAcceptCookie(true);
        web.addJavascriptInterface(new Bars(), "StudioApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) {
                    picking.onReceiveValue(null);
                }
                picking = done;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(i, PICK);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    return false;
                }
                return true;
            }
        });
        if (!link(getIntent())) {
            open();
        }
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        link(i);
    }

    private boolean link(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !"pokestudio".equals(u.getScheme())) {
            return false;
        }
        setIntent(new Intent());      // used up: starting again must not pair again with an old code
        pair(u.getLastPathSegment());
        return true;
    }

    /** The code: 4 bytes address, 2 bytes port, 9 bytes fingerprint, as base32. */
    private void pair(String all40) {
        boolean whole = all40 != null && all40.matches("[A-Z2-7]{40}");      // scanned: 16 more letters, the key that lets it straight in
        String code = whole ? all40.substring(0, 24) : all40;
        byte[] b = new byte[15];
        long bits = 0;
        int have = 0;
        int n = 0;
        String all = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        for (int i = 0; code != null && code.length() == 24 && i < 24; i++) {
            int v = all.indexOf(code.charAt(i));
            if (v < 0) {
                break;
            }
            bits = bits << 5 | v;
            have += 5;
            if (have >= 8) {
                have -= 8;
                b[n++] = (byte) (bits >> have);
            }
        }
        String host = (b[0] & 255) + "." + (b[1] & 255) + "." + (b[2] & 255) + "." + (b[3] & 255);
        try {
            if (n != 15 || !InetAddress.getByAddress(Arrays.copyOf(b, 4)).isSiteLocalAddress()) {      // a home address, never one out on the internet
                setup("bad");
                return;
            }
        } catch (java.net.UnknownHostException e) {
            setup("bad");
            return;
        }
        store.edit().putString("host", host).putInt("port", (b[4] & 255) << 8 | b[5] & 255).putString("pin", Base64.encodeToString(Arrays.copyOfRange(b, 6, 15), Base64.NO_WRAP)).apply();
        web.clearSslPreferences();      // a new code: look at the certificate again, whatever was fine before
        fresh = true;
        key = whole ? all40.substring(24) : null;
        run++;      // and give up any search for the last one
        searching = false;
        open();
    }

    private String home() {
        return "https://" + store.getString("host", "") + ":" + store.getInt("port", 0) + "/";
    }

    private void open() {
        if (store.getString("pin", null) == null) {
            setup("");
        } else {
            setup("look");
            search();
        }
    }

    private void setup(String why) {
        web.loadUrl(SETUP + "#" + why);
    }

    private boolean ours(Certificate c) {
        try {
            byte[] k = c.getPublicKey().getEncoded();      // the last 65 bytes are the key itself
            byte[] h = MessageDigest.getInstance("SHA-256").digest(Arrays.copyOfRange(k, k.length - 65, k.length));
            return MessageDigest.isEqual(Arrays.copyOf(h, 9), Base64.decode(store.getString("pin", ""), Base64.NO_WRAP));
        } catch (Exception e) {
            return false;
        }
    }

    /** A page that knows the edges of the screen gets all of it and is told how far the clock and the camera reach. Any other page stays between the bars. */
    private void place() {
        int[] e = edges;
        if (!whole) {
            web.setPadding(0, 0, 0, 0);
            margins(e[3], e[0], e[1], e[2]);
            return;
        }
        margins(0, 0, 0, keyboard ? e[2] : 0);
        float d = getResources().getDisplayMetrics().density;
        web.evaluateJavascript("window.appEdges&&appEdges(" + e[0] / d + "," + e[1] / d + "," + (keyboard ? 0 : e[2] / d) + "," + e[3] / d + ")", null);
    }

    private void margins(int l, int t, int r, int b) {
        android.widget.FrameLayout.LayoutParams p = (android.widget.FrameLayout.LayoutParams) web.getLayoutParams();
        if (p.leftMargin != l || p.topMargin != t || p.rightMargin != r || p.bottomMargin != b) {
            p.setMargins(l, t, r, b);
            web.setLayoutParams(p);
        }
    }

    private void show() {
        int f = android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (light) {
            f |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        if (whole && room) {      // like a game: a swipe from the edge shows the bars for a moment
            f |= android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        }
        frame.setSystemUiVisibility(f);
        frame.requestApplyInsets();
    }

    @Override
    public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) {
            show();
        }
    }

    /** All a page may ask of the app: the colour behind the phone's own bars, and the whole screen. */
    private class Bars {
        @android.webkit.JavascriptInterface
        public void bars(String colour) {
            if (colour == null || !colour.matches("#[0-9a-f]{6}")) {
                return;
            }
            final int c = 0xff000000 | Integer.parseInt(colour.substring(1), 16);
            final boolean bright = ((c >> 16 & 255) * 3 + (c >> 8 & 255) * 6 + (c & 255)) / 10 > 140;
            runOnUiThread(new Runnable() {
                public void run() {
                    frame.setBackgroundColor(c);
                    light = bright;
                    show();
                }
            });
        }

        @android.webkit.JavascriptInterface
        public void edge(final boolean game) {
            runOnUiThread(new Runnable() {
                public void run() {
                    whole = true;
                    room = game;
                    show();
                    place();
                }
            });
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("pokestudio".equals(u.getScheme())) {
                // Only the app's own first screen may choose another PC.
                if (v.getUrl() != null && v.getUrl().startsWith(SETUP)) {
                    if ("retry".equals(u.getHost())) {
                        search();
                    } else {
                        pair(u.getLastPathSegment());
                    }
                }
                return true;
            }
            if (u.toString().startsWith(home())) {
                return false;
            }
            if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    // no browser: stay here
                }
            }
            return true;
        }

        @Override
        public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) {
            try {
                byte[] b = SslCertificate.saveState(e.getCertificate()).getByteArray("x509-certificate");
                X509Certificate c = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(b));
                c.checkValidity();
                if (e.getUrl().startsWith(home()) && ours(c)) {
                    h.proceed();
                    return;
                }
            } catch (Exception x) {
                // not a certificate we can read: refuse
            }
            h.cancel();
        }

        @Override
        public void onPageStarted(WebView v, String u, android.graphics.Bitmap icon) {
            whole = false;      // until the new page asks
            light = false;
            frame.setBackgroundColor(0xff20242c);
            show();
            place();
        }

        @Override
        public void onPageFinished(WebView v, String u) {
            CookieManager.getInstance().flush();      // keep the phone's pass now: Android itself takes its time, and forgets it if the app is closed first
            if (fresh && u.startsWith(home()) && "Poke Studio".equals(v.getTitle())) {      // the room, not the door
                fresh = false;
                recreate();      // a web view that has shown other pages first sometimes drew the room as scrambled memory
            }
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame() && !r.getUrl().toString().startsWith(SETUP)) {
                search();      // off, or another computer has that address now
            }
        }
    }

    /** The PC may have a new address: ask every address of this home network, and take the one with the right key. */
    private void search() {
        if (searching) {
            return;
        }
        searching = true;
        final int mine = run;
        final int port = store.getInt("port", 0);
        new Thread(new Runnable() {
            public void run() {
                final AtomicReference<String> found = new AtomicReference<>();
                ExecutorService pool = Executors.newFixedThreadPool(48);
                try {
                    final TrustManager any = new X509TrustManager() {      // the key is compared right after the handshake
                        public void checkClientTrusted(X509Certificate[] c, String a) { }

                        public void checkServerTrusted(X509Certificate[] c, String a) throws java.security.cert.CertificateException {
                            if (!ours(c[0])) {
                                throw new java.security.cert.CertificateException("not our PC");
                            }
                        }

                        public X509Certificate[] getAcceptedIssuers() {
                            return new X509Certificate[0];
                        }
                    };
                    final SSLContext tls = SSLContext.getInstance("TLS");
                    tls.init(null, new TrustManager[] {any}, null);
                    java.util.LinkedHashSet<String> all = new java.util.LinkedHashSet<>();
                    all.add(store.getString("host", ""));
                    for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                        for (InterfaceAddress a : n.getInterfaceAddresses()) {
                            if (a.getAddress() instanceof Inet4Address && a.getAddress().isSiteLocalAddress()) {
                                byte[] b = a.getAddress().getAddress();
                                for (int i = 1; i < 255; i++) {
                                    all.add((b[0] & 255) + "." + (b[1] & 255) + "." + (b[2] & 255) + "." + i);
                                }
                            }
                        }
                    }
                    boolean first = true;
                    for (final String ip : all) {
                        Runnable knock = new Runnable() {
                            public void run() {
                                if (found.get() != null) {
                                    return;
                                }
                                try (Socket s = new Socket()) {
                                    s.connect(new InetSocketAddress(ip, port), 900);
                                    s.setSoTimeout(3000);
                                    try (SSLSocket t = (SSLSocket) tls.getSocketFactory().createSocket(s, ip, port, true)) {
                                        t.startHandshake();
                                        found.compareAndSet(null, ip);
                                    }
                                } catch (Exception e) {
                                    // nobody there, or somebody else
                                }
                            }
                        };
                        if (first) {      // where it was last time, before bothering the whole network
                            knock.run();
                            first = false;
                        } else if (found.get() == null) {
                            pool.execute(knock);
                        }
                    }
                    pool.shutdown();
                    pool.awaitTermination(12, TimeUnit.SECONDS);
                } catch (Exception e) {
                    pool.shutdownNow();
                }
                runOnUiThread(new Runnable() {
                    public void run() {
                        if (mine != run || isDestroyed()) {
                            return;
                        }
                        searching = false;
                        if (found.get() != null) {
                            // It has the right key, so it is the same PC: the phone's pass goes along to its new address.
                            String pass = CookieManager.getInstance().getCookie(home());
                            store.edit().putString("host", found.get()).apply();
                            if (pass != null && pass.startsWith("phone=")) {
                                CookieManager.getInstance().setCookie(home(), pass.split(";")[0] + "; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict");
                            }
                            web.loadUrl(home() + (key == null ? "" : "#" + key));
                            key = null;
                        } else {
                            setup("lost");
                        }
                    }
                });
            }
        }).start();
    }

    @Override
    protected void onActivityResult(int what, int result, Intent d) {
        if (what != PICK || picking == null) {
            return;
        }
        Uri[] out = null;
        if (result == RESULT_OK && d != null && d.getClipData() != null) {
            out = new Uri[d.getClipData().getItemCount()];
            for (int i = 0; i < out.length; i++) {
                out[i] = d.getClipData().getItemAt(i).getUri();
            }
        } else if (result == RESULT_OK && d != null && d.getData() != null) {
            out = new Uri[] {d.getData()};
        }
        picking.onReceiveValue(out);
        picking = null;
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.phoneBack && phoneBack())", new ValueCallback<String>() {
            public void onReceiveValue(String used) {
                if (!"true".equals(used)) {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();      // no music from a pocket
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
