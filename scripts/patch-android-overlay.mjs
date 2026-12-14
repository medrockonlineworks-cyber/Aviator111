import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const javaDir = path.join(
  androidRoot,
  'app',
  'src',
  'main',
  'java',
  'com',
  'aviatorpredict',
  'app'
);
const manifestPath = path.join(
  androidRoot,
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);
const stylesV35Dir = path.join(
  androidRoot,
  'app',
  'src',
  'main',
  'res',
  'values-v35'
);

if (!fs.existsSync(androidRoot)) {
  console.error('Android project folder not found. Run `npx cap add android` first.');
  process.exit(1);
}

fs.mkdirSync(javaDir, { recursive: true });
fs.mkdirSync(stylesV35Dir, { recursive: true });

// 1. MainActivity.java: Register FloatingOverlayPlugin + enforce non-overlapping status/nav/IME insets
const mainActivityJava = `package com.aviatorpredict.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FloatingOverlayPlugin.class);
        registerPlugin(InAppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        int bgColor = Color.parseColor("#000000");
        window.getDecorView().setBackgroundColor(bgColor);

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(bgColor);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewAliveIfOverlayRunning();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewAliveIfOverlayRunning();
    }

    private void keepWebViewAliveIfOverlayRunning() {
        if (FloatingOverlayService.isServiceRunning()
            && getBridge() != null
            && getBridge().getWebView() != null) {
            try {
                getBridge().getWebView().onResume();
                getBridge().getWebView().resumeTimers();
            } catch (Exception ignored) {
            }
        }
    }
}
`;

// 2. FloatingOverlayPlugin.java: Capacitor plugin bridging JS <-> Android SYSTEM_ALERT_WINDOW, MediaProjection Auto-Record & FloatingOverlayService
const floatingOverlayPluginJava = `package com.aviatorpredict.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FloatingOverlay")
public class FloatingOverlayPlugin extends Plugin {

    private static FloatingOverlayPlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    private static void wakeWebViewIfNeeded() {
        final FloatingOverlayPlugin inst = activeInstance;
        if (inst == null || inst.getBridge() == null || inst.getBridge().getWebView() == null) return;
        inst.getBridge().getWebView().post(() -> {
            try {
                inst.getBridge().getWebView().onResume();
                inst.getBridge().getWebView().resumeTimers();
            } catch (Exception ignored) {
            }
        });
    }

    public static void emitOddAdded(long id, double value, long timestampMs) {
        if (activeInstance == null) return;
        wakeWebViewIfNeeded();
        JSObject data = new JSObject();
        data.put("id", id);
        data.put("value", value);
        data.put("timestamp", timestampMs);
        activeInstance.notifyListeners("overlayOddAdded", data, true);
    }

    public static void emitHistorySynced(double[] valuesNewestFirst) {
        if (activeInstance == null || valuesNewestFirst == null || valuesNewestFirst.length == 0) return;
        wakeWebViewIfNeeded();
        JSArray arr = new JSArray();
        for (double v : valuesNewestFirst) {
            if (Double.isFinite(v)) {
                arr.put(Double.valueOf(v));
            }
        }
        if (arr.length() == 0) return;
        JSObject data = new JSObject();
        data.put("values", arr);
        activeInstance.notifyListeners("overlayHistorySynced", data, true);
    }

    public static void emitPinkTracked(double odd, long crashTimeMs, boolean exactLive) {
        emitPinkTracked(odd, crashTimeMs, exactLive, false);
    }

    public static void emitPinkTracked(double odd, long crashTimeMs, boolean exactLive, boolean fromPopup) {
        if (activeInstance == null || odd < 10.0 || crashTimeMs <= 0L) return;
        wakeWebViewIfNeeded();
        JSObject data = new JSObject();
        data.put("odd", odd);
        data.put("crashTimeMs", crashTimeMs);
        data.put("exactLive", exactLive);
        data.put("fromPopup", fromPopup);
        activeInstance.notifyListeners("overlayPinkTracked", data, true);
    }

    public static void emitAutoRecordState(boolean active, String status) {
        if (activeInstance == null) return;
        wakeWebViewIfNeeded();
        JSObject data = new JSObject();
        data.put("active", active);
        data.put("status", status != null ? status : "");
        activeInstance.notifyListeners("overlayAutoRecordState", data, true);
    }

    public static void emitOverlayClosed() {
        if (activeInstance == null) return;
        JSObject data = new JSObject();
        activeInstance.notifyListeners("overlayClosed", data, true);
    }

    private boolean canDrawOverlays() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return Settings.canDrawOverlays(ctx);
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", canDrawOverlays());
        ret.put("supported", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !canDrawOverlays()) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } else {
            ret.put("opened", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startOverlay(PluginCall call) {
        JSObject ret = new JSObject();
        if (!canDrawOverlays()) {
            ret.put("started", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }

        Intent intent = new Intent(getContext(), FloatingOverlayService.class);
        intent.setAction(FloatingOverlayService.ACTION_START_OR_UPDATE);
        attachPayload(intent, call);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }

        ret.put("started", true);
        ret.put("needsPermission", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateData(PluginCall call) {
        JSObject ret = new JSObject();
        if (!FloatingOverlayService.isServiceRunning()) {
            ret.put("updated", false);
            call.resolve(ret);
            return;
        }

        Intent intent = new Intent(getContext(), FloatingOverlayService.class);
        intent.setAction(FloatingOverlayService.ACTION_START_OR_UPDATE);
        attachPayload(intent, call);
        getContext().startService(intent);

        ret.put("updated", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopOverlay(PluginCall call) {
        Intent intent = new Intent(getContext(), FloatingOverlayService.class);
        getContext().stopService(intent);
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void isRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("running", FloatingOverlayService.isServiceRunning());
        call.resolve(ret);
    }

    @PluginMethod
    public void startAutoRecord(PluginCall call) {
        JSObject ret = new JSObject();
        if (!canDrawOverlays()) {
            ret.put("requested", false);
            ret.put("needsOverlayPermission", true);
            call.resolve(ret);
            return;
        }
        Intent permIntent = new Intent(getContext(), ScreenCapturePermissionActivity.class);
        permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(permIntent);
        ret.put("requested", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAutoRecord(PluginCall call) {
        Intent intent = new Intent(getContext(), FloatingOverlayService.class);
        intent.setAction(FloatingOverlayService.ACTION_STOP_AUTO_RECORD);
        if (FloatingOverlayService.isServiceRunning()) {
            getContext().startService(intent);
        }
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void isAutoRecordRunning(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("active", FloatingOverlayService.isAutoRecordActive());
        call.resolve(ret);
    }

    @PluginMethod
    public void drainPendingOdds(PluginCall call) {
        Context ctx = getContext();
        FloatingOverlayService.ensureVaultLoaded(ctx);
        java.util.List<FloatingOverlayService.PendingOdd> pending =
            FloatingOverlayService.drainPendingOdds();
        JSArray arr = new JSArray();
        for (FloatingOverlayService.PendingOdd item : pending) {
            JSObject obj = new JSObject();
            obj.put("id", item.id);
            obj.put("value", item.value);
            obj.put("timestamp", item.timestamp);
            arr.put(obj);
        }
        java.util.List<Double> syncedBar = FloatingOverlayService.drainPendingSyncedBar(ctx);
        JSArray syncedArr = new JSArray();
        for (Double v : syncedBar) {
            if (v != null && Double.isFinite(v.doubleValue())) {
                syncedArr.put(v);
            }
        }
        java.util.List<FloatingOverlayService.TrackedPink> savedPinks =
            FloatingOverlayService.getTrackedPinksSnapshot(ctx);
        JSArray pinksArr = new JSArray();
        for (FloatingOverlayService.TrackedPink p : savedPinks) {
            if (p != null && Double.isFinite(p.odd) && p.odd >= 10.0 && p.crashTimeMs > 0L) {
                JSObject pObj = new JSObject();
                pObj.put("odd", p.odd);
                pObj.put("crashTimeMs", p.crashTimeMs);
                pObj.put("exactLive", p.exactLive);
                pObj.put("fromPopup", p.popupVerified);
                pinksArr.put(pObj);
            }
        }
        JSObject ret = new JSObject();
        ret.put("odds", arr);
        ret.put("syncedBar", syncedArr);
        ret.put("trackedPinks", pinksArr);
        call.resolve(ret);
    }

    @PluginMethod
    public void ackPendingOdds(PluginCall call) {
        long upToId = call.getLong("upToId", 0L);
        FloatingOverlayService.ackPendingOdds(upToId);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private static final String TRIAL_PREFS_NAME = "avp_device_trial_vault";
    private static final String TRIAL_PREF_JSON_KEY = "trial_json";
    private static final String TRIAL_PREF_HWM_KEY = "clock_hwm_ms";
    private static final String TRIAL_BACKUP_FILE = ".avp_device_trial.json";

    private String computeHardwareDeviceId(Context ctx) {
        String androidId = "";
        try {
            androidId = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
        } catch (Exception ignored) {
        }
        String raw = (androidId != null ? androidId : "")
            + "|" + (Build.BRAND != null ? Build.BRAND : "")
            + "|" + (Build.MODEL != null ? Build.MODEL : "")
            + "|" + (Build.DEVICE != null ? Build.DEVICE : "");
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder("AVP_AND_");
            for (int i = 0; i < 16 && i < digest.length; i++) {
                sb.append(String.format(java.util.Locale.US, "%02x", digest[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return "AVP_AND_" + Integer.toHexString(raw.hashCode());
        }
    }

    private long extractTrialStartedAtMs(String json) {
        if (json == null || json.trim().isEmpty()) return Long.MAX_VALUE;
        try {
            org.json.JSONObject obj = new org.json.JSONObject(json);
            long s = obj.optLong("startedAtMs", Long.MAX_VALUE);
            return s > 0L ? s : Long.MAX_VALUE;
        } catch (Exception ignored) {
            return Long.MAX_VALUE;
        }
    }

    private String pickEarlierTrialJson(String a, String b) {
        boolean hasA = a != null && !a.trim().isEmpty();
        boolean hasB = b != null && !b.trim().isEmpty();
        if (!hasA) return hasB ? b : null;
        if (!hasB) return a;
        return extractTrialStartedAtMs(a) <= extractTrialStartedAtMs(b) ? a : b;
    }

    private void persistNativeTrialBackup(Context ctx, String trialJson, long hwmMs) {
        try {
            android.content.SharedPreferences prefs =
                ctx.getSharedPreferences(TRIAL_PREFS_NAME, Context.MODE_PRIVATE);
            android.content.SharedPreferences.Editor ed = prefs.edit();
            if (trialJson != null && !trialJson.isEmpty()) {
                ed.putString(TRIAL_PREF_JSON_KEY, trialJson);
            }
            if (hwmMs > 0L) {
                ed.putLong(TRIAL_PREF_HWM_KEY, hwmMs);
            }
            ed.apply();
        } catch (Exception ignored) {
        }
        try {
            org.json.JSONObject fileObj = new org.json.JSONObject();
            if (trialJson != null && !trialJson.isEmpty()) {
                fileObj.put("trialJson", trialJson);
            }
            fileObj.put("clockHwmMs", hwmMs);
            java.io.File file = new java.io.File(ctx.getFilesDir(), TRIAL_BACKUP_FILE);
            java.io.FileOutputStream fos = new java.io.FileOutputStream(file);
            fos.write(fileObj.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            fos.close();
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public synchronized void getDeviceTrialVault(PluginCall call) {
        Context ctx = getContext();
        String deviceId = computeHardwareDeviceId(ctx);
        String prefsTrial = null;
        long prefsHwm = 0L;
        try {
            android.content.SharedPreferences prefs =
                ctx.getSharedPreferences(TRIAL_PREFS_NAME, Context.MODE_PRIVATE);
            prefsTrial = prefs.getString(TRIAL_PREF_JSON_KEY, null);
            prefsHwm = prefs.getLong(TRIAL_PREF_HWM_KEY, 0L);
        } catch (Exception ignored) {
        }

        String fileTrial = null;
        long fileHwm = 0L;
        try {
            java.io.File file = new java.io.File(ctx.getFilesDir(), TRIAL_BACKUP_FILE);
            if (file.exists() && file.length() > 0 && file.length() < 16384) {
                java.io.FileInputStream fis = new java.io.FileInputStream(file);
                byte[] buf = new byte[(int) file.length()];
                int read = fis.read(buf);
                fis.close();
                if (read > 0) {
                    org.json.JSONObject obj = new org.json.JSONObject(
                        new String(buf, 0, read, java.nio.charset.StandardCharsets.UTF_8)
                    );
                    if (obj.has("trialJson")) {
                        fileTrial = obj.optString("trialJson", null);
                    }
                    fileHwm = obj.optLong("clockHwmMs", 0L);
                }
            }
        } catch (Exception ignored) {
        }

        String canonicalTrial = pickEarlierTrialJson(prefsTrial, fileTrial);
        long now = System.currentTimeMillis();
        long canonicalHwm = Math.max(now, Math.max(prefsHwm, fileHwm));
        if ((canonicalTrial != null && (!canonicalTrial.equals(prefsTrial) || !canonicalTrial.equals(fileTrial)))
            || canonicalHwm > prefsHwm || canonicalHwm > fileHwm) {
            persistNativeTrialBackup(ctx, canonicalTrial, canonicalHwm);
        }

        JSObject ret = new JSObject();
        ret.put("deviceId", deviceId);
        ret.put("trialJson", canonicalTrial != null ? canonicalTrial : "");
        ret.put("clockHwmMs", canonicalHwm);
        call.resolve(ret);
    }

    @PluginMethod
    public synchronized void saveDeviceTrialVault(PluginCall call) {
        Context ctx = getContext();
        String deviceId = computeHardwareDeviceId(ctx);
        String incomingTrial = call.getString("trialJson", "");
        long incomingHwm = call.getLong("clockHwmMs", 0L);

        String existingTrial = null;
        long existingHwm = 0L;
        try {
            android.content.SharedPreferences prefs =
                ctx.getSharedPreferences(TRIAL_PREFS_NAME, Context.MODE_PRIVATE);
            existingTrial = prefs.getString(TRIAL_PREF_JSON_KEY, null);
            existingHwm = prefs.getLong(TRIAL_PREF_HWM_KEY, 0L);
        } catch (Exception ignored) {
        }

        String canonicalTrial = pickEarlierTrialJson(existingTrial, incomingTrial);
        long canonicalHwm = Math.max(System.currentTimeMillis(), Math.max(existingHwm, incomingHwm));
        persistNativeTrialBackup(ctx, canonicalTrial, canonicalHwm);

        JSObject ret = new JSObject();
        ret.put("saved", true);
        ret.put("deviceId", deviceId);
        ret.put("trialJson", canonicalTrial != null ? canonicalTrial : "");
        ret.put("clockHwmMs", canonicalHwm);
        call.resolve(ret);
    }

    private void attachPayload(Intent intent, PluginCall call) {
        intent.putExtra("pointText", call.getString("pointText", "--"));
        intent.putExtra("colorLabel", call.getString("colorLabel", "Blue"));
        intent.putExtra("rangeText", call.getString("rangeText", "1.00x – 2.85x"));
        intent.putExtra("subBandsText", call.getString("subBandsText", ""));
        intent.putExtra("coverageText", call.getString("coverageText", ""));
        intent.putExtra("lastOddText", call.getString("lastOddText", "After --"));
        intent.putExtra("verdictText", call.getString("verdictText", ""));
        intent.putExtra("roundCount", call.getInt("roundCount", 0));
        intent.putExtra("recentHistoryCsv", call.getString("recentHistoryCsv", ""));
        intent.putExtra("recentTimestampsCsv", call.getString("recentTimestampsCsv", ""));
        intent.putExtra("trackedPinksCsv", call.getString("trackedPinksCsv", ""));
    }
}
`;

// 2b. ScreenCapturePermissionActivity.java: Translucent activity that asks Android MediaProjection consent over the game
const screenCapturePermissionActivityJava = `package com.aviatorpredict.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;

public class ScreenCapturePermissionActivity extends Activity {

    private static final int REQ_MEDIA_PROJECTION = 9412;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        MediaProjectionManager mpm =
            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (mpm == null) {
            FloatingOverlayPlugin.emitAutoRecordState(false, "Screen capture unavailable on this device.");
            finish();
            return;
        }
        try {
            startActivityForResult(mpm.createScreenCaptureIntent(), REQ_MEDIA_PROJECTION);
        } catch (Exception e) {
            FloatingOverlayPlugin.emitAutoRecordState(false, "Could not request screen capture permission.");
            finish();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_MEDIA_PROJECTION && resultCode == RESULT_OK && data != null) {
            Intent svc = new Intent(this, FloatingOverlayService.class);
            svc.setAction(FloatingOverlayService.ACTION_START_AUTO_RECORD);
            svc.putExtra(FloatingOverlayService.EXTRA_RESULT_CODE, resultCode);
            svc.putExtra(FloatingOverlayService.EXTRA_RESULT_DATA, data);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } else {
            FloatingOverlayPlugin.emitAutoRecordState(false, "Auto-record permission cancelled.");
        }
        finish();
    }
}
`;

// 3. FloatingOverlayService.java: Draggable floating panel + Live Auto-Record Aviator history-bar OCR reader
const floatingOverlayServiceJava = `package com.aviatorpredict.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.text.InputType;
import android.text.format.DateFormat;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class FloatingOverlayService extends Service {

    public static final String ACTION_START_OR_UPDATE = "com.aviatorpredict.app.OVERLAY_UPDATE";
    public static final String ACTION_STOP = "com.aviatorpredict.app.OVERLAY_STOP";
    public static final String ACTION_START_AUTO_RECORD = "com.aviatorpredict.app.START_AUTO_RECORD";
    public static final String ACTION_STOP_AUTO_RECORD = "com.aviatorpredict.app.STOP_AUTO_RECORD";
    public static final String EXTRA_RESULT_CODE = "media_proj_result_code";
    public static final String EXTRA_RESULT_DATA = "media_proj_result_data";

    private static final String CHANNEL_ID = "aviator_floating_overlay_ch";
    private static final int NOTIFICATION_ID = 7071;
    private static final long SCAN_INTERVAL_MS = 750L;
    private static final int MAX_NATIVE_HISTORY = 1200;
    private static final int MAX_TRACKED_PINKS = 200;
    private static final int MAX_TRACKED_PURPLES = 250;
    private static final String PREFS_VAULT = "aviator_overlay_vault_v1";
    private static final String KEY_HISTORY_CSV = "history_csv";
    private static final String KEY_TIMESTAMPS_CSV = "timestamps_csv";
    private static final String KEY_PINKS_CSV = "tracked_pinks_csv";
    private static final String KEY_PURPLES_CSV = "tracked_purples_csv";
    private static final String KEY_PENDING_BAR_CSV = "pending_synced_bar_csv";
    private static final String KEY_OVERLAY_WIDTH_DP = "overlay_width_dp";
    private static final String KEY_OVERLAY_HEIGHT_DP = "overlay_height_dp";
    private static final int DEFAULT_OVERLAY_WIDTH_DP = 260;
    private static final int MIN_OVERLAY_WIDTH_DP = 188;
    private static final int MIN_OVERLAY_HEIGHT_DP = 136;

    private static final Pattern MULTIPLIER_X_PATTERN =
        Pattern.compile("^([0-9OoIl]{1,5}[.,][0-9OoIl]{1,2})[xX×]$");
    private static final Pattern MULTIPLIER_FIND_PATTERN =
        Pattern.compile("([0-9OoIl]{1,5}[.,][0-9OoIl]{1,2})[xX×]");
    private static final Pattern MULTIPLIER_NUM_PATTERN =
        Pattern.compile("^([0-9OoIl]{1,5}[.,][0-9OoIl]{1,2})$");
    private static final Pattern STRICT_TWO_DEC_NUM_PATTERN =
        Pattern.compile("^([0-9OoIl]{1,5}[.,][0-9OoIl]{2})$");
    private static final Pattern POPUP_ROUND_ID_PATTERN =
        Pattern.compile("\\\\bROUND\\\\s*#?\\\\s*[0-9OoIl]{4,}\\\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern POPUP_MULT_FIND_PATTERN =
        Pattern.compile("([0-9OoIl]{1,5}\\\\s*[.,]\\\\s*[0-9OoIl]{1,2})\\\\s*[xX×]");
    private static final Pattern POPUP_HEADER_DECIMAL_PATTERN =
        Pattern.compile("(?<![0-9A-Fa-f:])([0-9OoIl]{1,5}\\\\s*[.,]\\\\s*[0-9OoIl]{2})(?![0-9A-Fa-f:])");
    private static final Pattern POPUP_TIME_HMS_PATTERN =
        Pattern.compile(
            "(?<![0-9A-Fa-f])([0-2OoIl]?[0-9OoIl])\\\\s*[:;]\\\\s*([0-5OoIl][0-9OoIl])\\\\s*[:;.]\\\\s*([0-5OoIl][0-9OoIl])(?:\\\\s*(AM|PM))?(?:\\\\s*(UTC|GMT))?(?![0-9A-Fa-f])",
            Pattern.CASE_INSENSITIVE
        );
    private static final Pattern POPUP_TIME_HM_PATTERN =
        Pattern.compile(
            "(?<![0-9A-Fa-f])([0-2OoIl]?[0-9OoIl])\\\\s*:\\\\s*([0-5OoIl][0-9OoIl])(?:\\\\s*(AM|PM))?(?:\\\\s*(UTC|GMT))?(?![0-9A-Fa-f:])",
            Pattern.CASE_INSENSITIVE
        );
    private static final Pattern HEX_NOISE_PATTERN =
        Pattern.compile("[0-9a-fA-F]{14,}");

    private static volatile boolean running = false;
    private static volatile boolean autoRecordActive = false;
    private static volatile boolean vaultLoaded = false;
    private static volatile Context appContextRef = null;

    public static class PendingOdd {
        public final long id;
        public final double value;
        public final long timestamp;

        public PendingOdd(long id, double value, long timestamp) {
            this.id = id;
            this.value = value;
            this.timestamp = timestamp;
        }
    }

    public static class TrackedPink {
        public final double odd;
        public final long crashTimeMs;
        public final boolean exactLive;
        public final boolean popupVerified;

        public TrackedPink(double odd, long crashTimeMs, boolean exactLive) {
            this(odd, crashTimeMs, exactLive, false);
        }

        public TrackedPink(double odd, long crashTimeMs, boolean exactLive, boolean popupVerified) {
            this.odd = odd;
            this.crashTimeMs = crashTimeMs;
            this.exactLive = exactLive;
            this.popupVerified = popupVerified;
        }
    }

    private static final int PINK_TRACK_UNCHANGED = 0;
    private static final int PINK_TRACK_NEW = 1;
    private static final int PINK_TRACK_VERIFIED_SAME = 2;
    private static final int PINK_TRACK_UPDATED_FROM_POPUP = 3;

    private static class PinkTrackOutcome {
        final int status;
        final long previousCrashTimeMs;

        PinkTrackOutcome(int status, long previousCrashTimeMs) {
            this.status = status;
            this.previousCrashTimeMs = previousCrashTimeMs;
        }
    }

    public static class TrackedPurple {
        public final double odd;
        public final long crashTimeMs;
        public final boolean exactLive;

        public TrackedPurple(double odd, long crashTimeMs, boolean exactLive) {
            this.odd = odd;
            this.crashTimeMs = crashTimeMs;
            this.exactLive = exactLive;
        }
    }

    private static final int[] PINK_CYCLE_MINUTES = {
        5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60
    };
    private static final long PINK_NEAR_LEAD_SEC = 60L;
    private static final long PINK_NOW_LEAD_SEC = 15L;
    private static final long PINK_NOW_TAIL_SEC = 45L;

    private static final Object HISTORY_LOCK = new Object();
    private static final List<Double> nativeHistory = new ArrayList<>();
    private static final List<Long> nativeTimestamps = new ArrayList<>();
    private static final List<TrackedPink> trackedPinks = new ArrayList<>();
    private static final List<TrackedPurple> trackedPurples = new ArrayList<>();
    private static final List<PendingOdd> pendingOddsQueue = new ArrayList<>();
    private static List<Double> pendingSyncedBarNewestFirst = null;
    private static long nextPendingOddId = 1L;
    private static volatile long lastNativeMutationMs = 0L;

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private LinearLayout rootContainer;
    private LinearLayout headerBar;
    private LinearLayout middleRow;
    private ScrollView bodyScrollView;
    private LinearLayout bodyContainer;
    private LinearLayout rightEdgeHandle;
    private LinearLayout bottomResizeRow;
    private LinearLayout bottomVerticalHandle;
    private View cornerGrip;
    private LinearLayout inputRow;
    private LinearLayout predCard;
    private LinearLayout colorOddRow;
    private LinearLayout rangeRow;
    private TextView headerTitle;
    private TextView headerClockView;
    private TextView autoBtn;
    private TextView openBtn;
    private TextView toggleBtn;
    private TextView closeBtn;
    private Button addBtn;
    private TextView colorLbl;
    private TextView oddLbl;
    private TextView rangeLabel;
    private TextView lastOddTextView;
    private TextView colorTextView;
    private TextView pointTextView;
    private TextView rangeTextView;
    private View topDivider;
    private View midDivider;
    private View pinkAlertDivider;
    private LinearLayout pinkAlertContainer;
    private TextView pinkAlertTitleView;
    private TextView pinkAlertDetailView;
    private EditText oddInput;
    private int expandedWidthDp = DEFAULT_OVERLAY_WIDTH_DP;
    private int expandedHeightDp = 0; // 0 = WRAP_CONTENT
    private long lastResizeTapMs = 0L;
    private boolean isCollapsed = false;
    private boolean isFocusable = false;
    private boolean pinkTickerActive = false;
    private long lastPredictionMinuteIdx = -1L;
    private volatile long syncedUtcBaseMs = 0L;
    private volatile long syncedElapsedBaseMs = 0L;

    // Overlay screen bounds (in screen px) so OCR masks out our own widget
    private volatile int overlayLeft = 0;
    private volatile int overlayTop = 0;
    private volatile int overlayRight = 0;
    private volatile int overlayBottom = 0;

    // MediaProjection + ML Kit live Auto-Record state
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private HandlerThread captureThread;
    private Handler captureHandler;
    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private TextRecognizer textRecognizer;
    private final AtomicBoolean ocrBusy = new AtomicBoolean(false);
    private volatile long ocrBusySinceMs = 0L;
    private int screenWidth = 1080;
    private int screenHeight = 1920;
    private int captureWidth = 720;
    private int captureHeight = 1280;
    private float captureScale = 1f;

    // Shift-detection & debounce state
    private List<Double> lastConfirmedBar = null;
    private List<Double> pendingBar = null;
    private int pendingStreak = 0;
    private int mismatchStreak = 0;

    // Clicked Pink Round-Details popup scan dedupe & brief confirmation banner
    private double lastScannedPopupOdd = 0.0;
    private long lastScannedPopupTimeMs = 0L;
    private long lastScannedPopupAtMs = 0L;
    private volatile long lastPopupConfirmUntilMs = 0L;
    private volatile String lastPopupConfirmTitle = null;
    private volatile String lastPopupConfirmDetail = null;

    public static boolean isServiceRunning() {
        return running;
    }

    public static boolean isAutoRecordActive() {
        return autoRecordActive;
    }

    public static void ensureVaultLoaded(Context ctx) {
        if (ctx != null) {
            appContextRef = ctx.getApplicationContext();
        }
        Context useCtx = appContextRef;
        if (useCtx == null) return;
        synchronized (HISTORY_LOCK) {
            if (vaultLoaded) return;
            vaultLoaded = true;
            try {
                SharedPreferences prefs = useCtx.getSharedPreferences(PREFS_VAULT, Context.MODE_PRIVATE);
                if (nativeHistory.isEmpty()) {
                    String hCsv = prefs.getString(KEY_HISTORY_CSV, "");
                    String tCsv = prefs.getString(KEY_TIMESTAMPS_CSV, "");
                    if (hCsv != null && !hCsv.isEmpty()) {
                        String[] hParts = hCsv.split(",");
                        String[] tParts = (tCsv != null && !tCsv.isEmpty()) ? tCsv.split(",") : new String[0];
                        List<Double> vals = new ArrayList<>(hParts.length);
                        List<Long> ts = new ArrayList<>(hParts.length);
                        for (int i = 0; i < hParts.length; i++) {
                            try {
                                double v = Double.parseDouble(hParts[i].trim());
                                if (Double.isFinite(v) && v >= 1.0 && v <= 1000000.0) {
                                    vals.add(v);
                                    long parsedT = 0L;
                                    if (i < tParts.length) {
                                        try {
                                            parsedT = Long.parseLong(tParts[i].trim());
                                        } catch (NumberFormatException ignored) {
                                        }
                                    }
                                    ts.add(parsedT);
                                }
                            } catch (NumberFormatException ignored) {
                            }
                        }
                        if (!vals.isEmpty()) {
                            long now = System.currentTimeMillis();
                            long cursor = now;
                            for (int i = vals.size() - 1; i >= 0; i--) {
                                if (ts.get(i) <= 0L) {
                                    ts.set(i, cursor);
                                } else {
                                    cursor = ts.get(i);
                                }
                                cursor -= estimateRoundDurationMs(vals.get(i));
                            }
                            nativeHistory.addAll(vals);
                            nativeTimestamps.addAll(ts);
                        }
                    }
                }

                String pCsv = prefs.getString(KEY_PINKS_CSV, "");
                if (pCsv != null && !pCsv.isEmpty()) {
                    parseTrackedPinksCsvLocked(pCsv);
                }

                String purCsv = prefs.getString(KEY_PURPLES_CSV, "");
                if (purCsv != null && !purCsv.isEmpty()) {
                    parseTrackedPurplesCsvLocked(purCsv);
                }

                if (pendingSyncedBarNewestFirst == null) {
                    String barCsv = prefs.getString(KEY_PENDING_BAR_CSV, "");
                    if (barCsv != null && !barCsv.isEmpty()) {
                        String[] bParts = barCsv.split(",");
                        List<Double> barVals = new ArrayList<>(bParts.length);
                        for (String bp : bParts) {
                            try {
                                double v = Double.parseDouble(bp.trim());
                                if (Double.isFinite(v) && v >= 1.0 && v <= 1000000.0) {
                                    barVals.add(v);
                                }
                            } catch (NumberFormatException ignored) {
                            }
                        }
                        if (!barVals.isEmpty()) {
                            pendingSyncedBarNewestFirst = barVals;
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    private static void saveVaultToDiskLocked() {
        Context useCtx = appContextRef;
        if (useCtx == null) return;
        try {
            StringBuilder hSb = new StringBuilder();
            StringBuilder tSb = new StringBuilder();
            int hStart = Math.max(0, nativeHistory.size() - MAX_NATIVE_HISTORY);
            for (int i = hStart; i < nativeHistory.size(); i++) {
                if (hSb.length() > 0) {
                    hSb.append(',');
                    tSb.append(',');
                }
                hSb.append(String.format(Locale.US, "%.2f", nativeHistory.get(i)));
                tSb.append(i < nativeTimestamps.size() ? nativeTimestamps.get(i) : System.currentTimeMillis());
            }

            StringBuilder pSb = new StringBuilder();
            for (int i = 0; i < trackedPinks.size(); i++) {
                TrackedPink p = trackedPinks.get(i);
                if (pSb.length() > 0) pSb.append(',');
                pSb.append(String.format(Locale.US, "%.2f", p.odd))
                    .append('@')
                    .append(p.crashTimeMs)
                    .append('@')
                    .append(p.exactLive ? '1' : '0')
                    .append('@')
                    .append(p.popupVerified ? '1' : '0');
            }

            StringBuilder purSb = new StringBuilder();
            for (int i = 0; i < trackedPurples.size(); i++) {
                TrackedPurple pu = trackedPurples.get(i);
                if (purSb.length() > 0) purSb.append(',');
                purSb.append(String.format(Locale.US, "%.2f", pu.odd))
                    .append('@')
                    .append(pu.crashTimeMs)
                    .append('@')
                    .append(pu.exactLive ? '1' : '0');
            }

            StringBuilder bSb = new StringBuilder();
            if (pendingSyncedBarNewestFirst != null) {
                for (int i = 0; i < pendingSyncedBarNewestFirst.size(); i++) {
                    if (bSb.length() > 0) bSb.append(',');
                    bSb.append(String.format(Locale.US, "%.2f", pendingSyncedBarNewestFirst.get(i)));
                }
            }

            SharedPreferences prefs = useCtx.getSharedPreferences(PREFS_VAULT, Context.MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_HISTORY_CSV, hSb.toString())
                .putString(KEY_TIMESTAMPS_CSV, tSb.toString())
                .putString(KEY_PINKS_CSV, pSb.toString())
                .putString(KEY_PURPLES_CSV, purSb.toString())
                .putString(KEY_PENDING_BAR_CSV, bSb.toString())
                .apply();
        } catch (Exception ignored) {
        }
    }

    private static void parseTrackedPinksCsvLocked(String csv) {
        if (csv == null || csv.isEmpty()) return;
        String[] entries = csv.split(",");
        for (String entry : entries) {
            String trimmed = entry.trim();
            if (trimmed.isEmpty()) continue;
            String[] parts = trimmed.split("@");
            if (parts.length < 2) continue;
            try {
                double odd = Double.parseDouble(parts[0].trim());
                long ts = Long.parseLong(parts[1].trim());
                boolean exact = parts.length < 3 || !"0".equals(parts[2].trim());
                boolean verified = parts.length >= 4 && "1".equals(parts[3].trim());
                if (exact && Double.isFinite(odd) && odd >= 10.0 && odd <= 1000000.0 && ts > 0L) {
                    recordTrackedPinkInternalLocked(odd, ts, true, verified);
                }
            } catch (NumberFormatException ignored) {
            }
        }
    }

    private static void parseTrackedPurplesCsvLocked(String csv) {
        if (csv == null || csv.isEmpty()) return;
        String[] entries = csv.split(",");
        for (String entry : entries) {
            String trimmed = entry.trim();
            if (trimmed.isEmpty()) continue;
            String[] parts = trimmed.split("@");
            if (parts.length < 2) continue;
            try {
                double odd = Double.parseDouble(parts[0].trim());
                long ts = Long.parseLong(parts[1].trim());
                boolean exact = parts.length < 3 || !"0".equals(parts[2].trim());
                if (Double.isFinite(odd) && odd >= 2.0 && odd < 10.0 && ts > 0L) {
                    recordTrackedPurpleLocked(odd, ts, exact);
                }
            } catch (NumberFormatException ignored) {
            }
        }
    }

    public static List<PendingOdd> drainPendingOdds() {
        synchronized (HISTORY_LOCK) {
            List<PendingOdd> out = new ArrayList<>(pendingOddsQueue);
            pendingOddsQueue.clear();
            return out;
        }
    }

    public static List<Double> drainPendingSyncedBar(Context ctx) {
        ensureVaultLoaded(ctx);
        synchronized (HISTORY_LOCK) {
            if (pendingSyncedBarNewestFirst == null || pendingSyncedBarNewestFirst.isEmpty()) {
                return new ArrayList<>();
            }
            List<Double> out = new ArrayList<>(pendingSyncedBarNewestFirst);
            pendingSyncedBarNewestFirst = null;
            saveVaultToDiskLocked();
            return out;
        }
    }

    public static List<TrackedPink> getTrackedPinksSnapshot(Context ctx) {
        ensureVaultLoaded(ctx);
        synchronized (HISTORY_LOCK) {
            return new ArrayList<>(trackedPinks);
        }
    }

    public static void ackPendingOdds(long upToId) {
        if (upToId <= 0L) return;
        synchronized (HISTORY_LOCK) {
            int i = 0;
            while (i < pendingOddsQueue.size()) {
                if (pendingOddsQueue.get(i).id <= upToId) {
                    pendingOddsQueue.remove(i);
                } else {
                    i++;
                }
            }
        }
    }

    private final Runnable pinkWatchTicker = new Runnable() {
        @Override
        public void run() {
            if (!running || !pinkTickerActive) return;
            updateHeaderClockUi();
            refreshPinkTimeAlertUi();
            // Silently refresh Color/Odd/Range on each device minute boundary so Purple & Pink time cycles stay live
            long curMinuteIdx = System.currentTimeMillis() / 60_000L;
            if (curMinuteIdx != lastPredictionMinuteIdx) {
                lastPredictionMinuteIdx = curMinuteIdx;
                boolean hasHistory;
                synchronized (HISTORY_LOCK) {
                    hasHistory = nativeHistory.size() >= 2;
                }
                if (hasHistory) {
                    computeAndRenderNativePrediction();
                }
            }
            long nowUtcMs = currentTrueUtcMs();
            long delayMs = 1000L - (nowUtcMs % 1000L);
            if (delayMs < 150L) delayMs += 1000L;
            mainHandler.postDelayed(this, delayMs);
        }
    };

    private void startPinkWatchTicker() {
        if (pinkTickerActive) return;
        pinkTickerActive = true;
        mainHandler.removeCallbacks(pinkWatchTicker);
        mainHandler.post(pinkWatchTicker);
    }

    private void stopPinkWatchTicker() {
        pinkTickerActive = false;
        mainHandler.removeCallbacks(pinkWatchTicker);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        appContextRef = getApplicationContext();
        ensureVaultLoaded(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        startAsForeground(false);
        createOverlayView();
        running = true;
        syncTrueUniversalTimeAsync();
        startPinkWatchTicker();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        appContextRef = getApplicationContext();
        ensureVaultLoaded(this);
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopAutoRecordCapture(false);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (rootContainer == null) {
            startAsForeground(false);
            createOverlayView();
        }
        running = true;
        startPinkWatchTicker();

        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_START_AUTO_RECORD.equals(action)) {
                int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED);
                Intent data = intent.getParcelableExtra(EXTRA_RESULT_DATA);
                if (resultCode == Activity.RESULT_OK && data != null) {
                    startAutoRecordCapture(resultCode, data);
                }
            } else if (ACTION_STOP_AUTO_RECORD.equals(action)) {
                stopAutoRecordCapture(true);
            } else {
                updateOverlayUi(intent);
            }
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopPinkWatchTicker();
        stopAutoRecordCapture(false);
        running = false;
        if (windowManager != null && rootContainer != null) {
            try {
                windowManager.removeView(rootContainer);
            } catch (Exception ignored) {
            }
            rootContainer = null;
        }
        FloatingOverlayPlugin.emitOverlayClosed();
        super.onDestroy();
    }

    private void startAsForeground(boolean includeMediaProjection) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Aviator Predict Floating Overlay",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps the draggable overlay and optional auto-recorder active");
            channel.setShowBadge(false);
            nm.createNotificationChannel(channel);
        }

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent openPending = PendingIntent.getActivity(this, 0, openAppIntent, piFlags);

        Intent stopIntent = new Intent(this, FloatingOverlayService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(this, 1, stopIntent, piFlags);

        String title = includeMediaProjection
            ? "Aviator Predict · Auto-Recording Live"
            : "Aviator Predict Overlay Active";
        String body = includeMediaProjection
            ? "Reading crashed odds from game history bar automatically"
            : "Drag panel on screen or tap Auto to read game odds";

        Notification notif = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Close", stopPending)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            int fgsTypes = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (includeMediaProjection) {
                fgsTypes |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            }
            startForeground(NOTIFICATION_ID, notif, fgsTypes);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && includeMediaProjection) {
            startForeground(NOTIFICATION_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(NOTIFICATION_ID, notif);
        }
    }

    private void syncOverlayBounds() {
        if (rootContainer == null || layoutParams == null) return;
        int w = rootContainer.getWidth();
        int h = rootContainer.getHeight();
        int[] screenLoc = new int[2];
        if (w > 0 && h > 0) {
            rootContainer.getLocationOnScreen(screenLoc);
            overlayLeft = screenLoc[0];
            overlayTop = screenLoc[1];
            overlayRight = screenLoc[0] + w;
            overlayBottom = screenLoc[1] + h;
        } else {
            overlayLeft = layoutParams.x;
            overlayTop = layoutParams.y;
            overlayRight = layoutParams.x + dp(expandedWidthDp);
            overlayBottom = layoutParams.y + dp(expandedHeightDp > 0 ? expandedHeightDp : 215);
        }
    }

    private void updateAutoButtonUi(boolean active) {
        mainHandler.post(() -> {
            if (autoBtn == null) return;
            if (active) {
                autoBtn.setText("Auto ●");
                autoBtn.setTextColor(Color.parseColor("#34D399"));
                autoBtn.setBackground(roundedBg("#064E3B", "#10B981", 6));
            } else {
                autoBtn.setText("Auto");
                autoBtn.setTextColor(Color.parseColor("#E2E8F0"));
                autoBtn.setBackground(roundedBg("#0F172A", "#334155", 6));
            }
            applyCurrentResponsiveSizing();
        });
    }

    private void startAutoRecordCapture(int resultCode, Intent data) {
        stopAutoRecordCapture(false);
        try {
            // Android 10–15 strictly requires mediaProjection FGS type BEFORE getMediaProjection()
            startAsForeground(true);

            MediaProjectionManager mpm =
                (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                FloatingOverlayPlugin.emitAutoRecordState(false, "MediaProjection service unavailable.");
                return;
            }

            DisplayMetrics dm = getResources().getDisplayMetrics();
            screenWidth = Math.max(480, dm.widthPixels);
            screenHeight = Math.max(800, dm.heightPixels);
            captureScale = screenWidth > 900 ? (900f / screenWidth) : 1f;
            captureWidth = Math.max(360, Math.round(screenWidth * captureScale));
            captureHeight = Math.max(640, Math.round(screenHeight * captureScale));
            int captureDpi = Math.max(120, Math.round(dm.densityDpi * captureScale));

            captureThread = new HandlerThread("AviatorAutoScan");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            mediaProjection = mpm.getMediaProjection(resultCode, data);
            if (mediaProjection == null) {
                stopAutoRecordCapture(true);
                FloatingOverlayPlugin.emitAutoRecordState(false, "Could not start screen reader.");
                return;
            }

            // Android 14+ requires registering a callback BEFORE createVirtualDisplay()
            mediaProjection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    mainHandler.post(() -> stopAutoRecordCapture(true));
                }
            }, captureHandler);

            imageReader = ImageReader.newInstance(
                captureWidth,
                captureHeight,
                PixelFormat.RGBA_8888,
                2
            );

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "AviatorAutoHistoryReader",
                captureWidth,
                captureHeight,
                captureDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
            );

            textRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            lastConfirmedBar = null;
            pendingBar = null;
            pendingStreak = 0;
            mismatchStreak = 0;
            ocrBusy.set(false);
            autoRecordActive = true;

            updateAutoButtonUi(true);
            FloatingOverlayPlugin.emitAutoRecordState(
                true,
                "Auto-Record active — watching Aviator history bar live"
            );

            captureHandler.postDelayed(scanRunnable, 900L);
        } catch (Exception e) {
            stopAutoRecordCapture(true);
            String msg = e.getMessage() != null ? e.getMessage() : "Auto-record failed to start.";
            FloatingOverlayPlugin.emitAutoRecordState(false, msg);
        }
    }

    private void stopAutoRecordCapture(boolean emitState) {
        boolean wasActive = autoRecordActive;
        autoRecordActive = false;
        if (captureHandler != null) {
            captureHandler.removeCallbacksAndMessages(null);
        }
        if (virtualDisplay != null) {
            try {
                virtualDisplay.release();
            } catch (Exception ignored) {
            }
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try {
                imageReader.close();
            } catch (Exception ignored) {
            }
            imageReader = null;
        }
        if (mediaProjection != null) {
            try {
                mediaProjection.stop();
            } catch (Exception ignored) {
            }
            mediaProjection = null;
        }
        if (textRecognizer != null) {
            try {
                textRecognizer.close();
            } catch (Exception ignored) {
            }
            textRecognizer = null;
        }
        if (captureThread != null) {
            try {
                captureThread.quitSafely();
            } catch (Exception ignored) {
            }
            captureThread = null;
            captureHandler = null;
        }
        lastConfirmedBar = null;
        pendingBar = null;
        pendingStreak = 0;
        mismatchStreak = 0;
        ocrBusy.set(false);

        if (running && wasActive) {
            try {
                startAsForeground(false);
            } catch (Exception ignored) {
            }
        }
        updateAutoButtonUi(false);
        if (emitState) {
            FloatingOverlayPlugin.emitAutoRecordState(false, "Auto-Record stopped.");
        }
    }

    private final Runnable scanRunnable = new Runnable() {
        @Override
        public void run() {
            if (!autoRecordActive || imageReader == null || textRecognizer == null) return;

            // Watchdog: never allow ocrBusy to wedge permanently if a task hangs or cancels
            if (ocrBusy.get() && ocrBusySinceMs > 0L && (System.currentTimeMillis() - ocrBusySinceMs) > 4000L) {
                ocrBusy.set(false);
                ocrBusySinceMs = 0L;
            }

            if (ocrBusy.compareAndSet(false, true)) {
                ocrBusySinceMs = System.currentTimeMillis();
                Image image = null;
                Bitmap fullBitmap = null;
                Bitmap cropped = null;
                try {
                    image = imageReader.acquireLatestImage();
                    if (image != null) {
                        Image.Plane[] planes = image.getPlanes();
                        ByteBuffer buffer = planes[0].getBuffer();
                        int pixelStride = planes[0].getPixelStride();
                        int rowStride = planes[0].getRowStride();
                        int rowPadding = rowStride - pixelStride * captureWidth;

                        fullBitmap = Bitmap.createBitmap(
                            captureWidth + rowPadding / pixelStride,
                            captureHeight,
                            Bitmap.Config.ARGB_8888
                        );
                        fullBitmap.copyPixelsFromBuffer(buffer);
                        image.close();
                        image = null;

                        // Crop top & expanded ROUND HISTORY + Round Details popup zone (6% to 74% of screen height — excludes status bar clock)
                        int cropTop = Math.max(0, Math.round(captureHeight * 0.06f));
                        int cropH = Math.min(
                            captureHeight - cropTop,
                            Math.max(180, Math.round(captureHeight * 0.68f))
                        );
                        cropped = Bitmap.createBitmap(fullBitmap, 0, cropTop, captureWidth, cropH);
                        fullBitmap.recycle();
                        fullBitmap = null;

                        // Mask out our own Floating Overlay exact physical bounds so OCR never reads our own prediction
                        Canvas maskCanvas = new Canvas(cropped);
                        Paint maskPaint = new Paint();
                        maskPaint.setColor(Color.BLACK);
                        maskPaint.setStyle(Paint.Style.FILL);
                        final int mLeft = Math.round(overlayLeft * captureScale) - 4;
                        final int mTop = Math.round(overlayTop * captureScale) - cropTop - 4;
                        final int mRight = Math.round(overlayRight * captureScale) + 4;
                        final int mBottom = Math.round(overlayBottom * captureScale) + 4 - cropTop;
                        if (mBottom > 0 && mTop < cropH && mRight > 0 && mLeft < captureWidth) {
                            maskCanvas.drawRect(
                                Math.max(0, mLeft),
                                Math.max(0, mTop),
                                Math.min(captureWidth, mRight),
                                Math.min(cropH, mBottom),
                                maskPaint
                            );
                        }

                        final Bitmap bitmapForOcr = cropped;
                        cropped = null;
                        InputImage inputImage = InputImage.fromBitmap(bitmapForOcr, 0);
                        textRecognizer.process(inputImage)
                            .addOnSuccessListener(visionText -> {
                                try {
                                    // First check if user clicked a round in ROUND HISTORY to inspect its timestamp popup
                                    boolean roundPopupOpen = scanRoundDetailsPopupForPink(visionText);
                                    if (!roundPopupOpen) {
                                        List<Double> bar = extractHistoryBar(visionText, mLeft, mTop, mRight, mBottom);
                                        if (bar != null && bar.size() >= 3) {
                                            processScannedBar(bar);
                                        }
                                    }
                                } finally {
                                    if (!bitmapForOcr.isRecycled()) {
                                        bitmapForOcr.recycle();
                                    }
                                    ocrBusySinceMs = 0L;
                                    ocrBusy.set(false);
                                }
                            })
                            .addOnFailureListener(e -> {
                                if (!bitmapForOcr.isRecycled()) {
                                    bitmapForOcr.recycle();
                                }
                                ocrBusySinceMs = 0L;
                                ocrBusy.set(false);
                            })
                            .addOnCanceledListener(() -> {
                                if (!bitmapForOcr.isRecycled()) {
                                    bitmapForOcr.recycle();
                                }
                                ocrBusySinceMs = 0L;
                                ocrBusy.set(false);
                            });
                    } else {
                        // Static screen (e.g. during Aviator betting countdown): unchanged pixels confirm pending bar
                        mainHandler.post(() -> {
                            if (autoRecordActive && pendingBar != null && pendingStreak == 1) {
                                processScannedBar(new ArrayList<>(pendingBar));
                            }
                        });
                        ocrBusySinceMs = 0L;
                        ocrBusy.set(false);
                    }
                } catch (Throwable t) {
                    if (image != null) {
                        try { image.close(); } catch (Exception ignored) {}
                    }
                    if (fullBitmap != null && !fullBitmap.isRecycled()) {
                        fullBitmap.recycle();
                    }
                    if (cropped != null && !cropped.isRecycled()) {
                        cropped.recycle();
                    }
                    ocrBusySinceMs = 0L;
                    ocrBusy.set(false);
                }
            }

            if (autoRecordActive && captureHandler != null) {
                captureHandler.postDelayed(this, SCAN_INTERVAL_MS);
            }
        }
    };

    private static class ChipToken {
        final double value;
        final int left;
        final int centerY;
        final int height;

        ChipToken(double value, int left, int centerY, int height) {
            this.value = value;
            this.left = left;
            this.centerY = centerY;
            this.height = height;
        }
    }

    private Double parseOcrMultiplier(String raw, boolean requireXSuffix) {
        if (raw == null) return null;
        String cleaned = raw.trim().replace(" ", "");
        Matcher m = requireXSuffix
            ? MULTIPLIER_X_PATTERN.matcher(cleaned)
            : MULTIPLIER_NUM_PATTERN.matcher(cleaned);
        if (!m.matches()) return null;
        String numStr = m.group(1)
            .replace('O', '0')
            .replace('o', '0')
            .replace('I', '1')
            .replace('l', '1')
            .replace(',', '.');
        try {
            double val = Double.parseDouble(numStr);
            if (val >= 1.00 && val <= 50000.0) {
                return Math.round(val * 100.0) / 100.0;
            }
        } catch (NumberFormatException ignored) {
        }
        return null;
    }

    private static class PopupLine {
        final String text;
        final String upper;
        final int left;
        final int right;
        final int top;
        final int centerY;
        final int height;
        final int multCount;

        PopupLine(String text, int left, int right, int top, int centerY, int height, int multCount) {
            this.text = text;
            this.upper = text.toUpperCase(Locale.US);
            this.left = left;
            this.right = right;
            this.top = top;
            this.centerY = centerY;
            this.height = Math.max(12, height);
            this.multCount = multCount;
        }
    }

    private static String cleanOcrDigits(String s) {
        if (s == null) return "";
        return s.replace('O', '0')
            .replace('o', '0')
            .replace('I', '1')
            .replace('l', '1');
    }

    private static Double extractSinglePopupMultiplier(String lineText, boolean allowBareHeaderDecimal) {
        if (lineText == null || lineText.isEmpty()) return null;
        if (HEX_NOISE_PATTERN.matcher(lineText).find()) return null;
        Matcher m = POPUP_MULT_FIND_PATTERN.matcher(lineText);
        Double found = null;
        while (m.find()) {
            String numStr = cleanOcrDigits(m.group(1)).replace(" ", "").replace(',', '.');
            try {
                double val = Double.parseDouble(numStr);
                if (val >= 1.00 && val <= 50000.0) {
                    double rounded = Math.round(val * 100.0) / 100.0;
                    if (found == null || rounded > found) {
                        found = rounded;
                    }
                }
            } catch (NumberFormatException ignored) {
            }
        }
        if (found != null || !allowBareHeaderDecimal) {
            return found;
        }
        // Fallback strictly for the top ROUND <id> <odd> <HH:mm:ss> header row when small colored 'x' is dropped by OCR
        String stripped = POPUP_TIME_HMS_PATTERN.matcher(lineText).replaceAll(" ");
        stripped = POPUP_TIME_HM_PATTERN.matcher(stripped).replaceAll(" ");
        stripped = POPUP_ROUND_ID_PATTERN.matcher(stripped).replaceAll(" ");
        Matcher mDec = POPUP_HEADER_DECIMAL_PATTERN.matcher(stripped);
        while (mDec.find()) {
            String numStr = cleanOcrDigits(mDec.group(1)).replace(" ", "").replace(',', '.');
            try {
                double val = Double.parseDouble(numStr);
                if (val >= 1.00 && val <= 50000.0) {
                    double rounded = Math.round(val * 100.0) / 100.0;
                    if (found == null || rounded > found) {
                        found = rounded;
                    }
                }
            } catch (NumberFormatException ignored) {
            }
        }
        return found;
    }

    private static int countPopupMultipliersInLine(String lineText) {
        if (lineText == null || lineText.isEmpty()) return 0;
        if (HEX_NOISE_PATTERN.matcher(lineText).find()) return 0;
        Matcher m = POPUP_MULT_FIND_PATTERN.matcher(lineText);
        int count = 0;
        while (m.find()) {
            count++;
        }
        return count;
    }

    private static long closestPastEpochInZone(
        int hour24,
        int minute,
        int second,
        TimeZone tz,
        long nowMs
    ) {
        Calendar cal = Calendar.getInstance(tz);
        cal.setTimeInMillis(nowMs);
        int baseYear = cal.get(Calendar.YEAR);
        int baseMonth = cal.get(Calendar.MONTH);
        int baseDay = cal.get(Calendar.DAY_OF_MONTH);

        long bestCand = -1L;
        long bestAbsAge = Long.MAX_VALUE;
        for (int dayDelta = -1; dayDelta <= 1; dayDelta++) {
            cal.clear();
            cal.set(baseYear, baseMonth, baseDay, hour24, minute, second);
            cal.set(Calendar.MILLISECOND, 0);
            cal.add(Calendar.DAY_OF_MONTH, dayDelta);
            long cand = cal.getTimeInMillis();
            long age = nowMs - cand;
            if (age < -120_000L || age > 12L * 3600_000L) {
                continue;
            }
            long absAge = Math.abs(age);
            if (absAge < bestAbsAge) {
                bestAbsAge = absAge;
                bestCand = cand;
            }
        }
        return bestCand;
    }

    private static long resolvePopupTimeToDeviceMs(
        int rawHour,
        int minute,
        int second,
        String ampm,
        String tzTag,
        long nowMs
    ) {
        if (minute < 0 || minute > 59 || second < 0 || second > 59) return -1L;
        int hour24;
        if (ampm != null && !ampm.isEmpty()) {
            if (rawHour < 1 || rawHour > 12) return -1L;
            boolean isPm = "PM".equalsIgnoreCase(ampm);
            hour24 = (rawHour % 12) + (isPm ? 12 : 0);
        } else {
            if (rawHour < 0 || rawHour > 23) return -1L;
            hour24 = rawHour;
        }

        TimeZone localTz = TimeZone.getDefault();
        TimeZone utcTz = TimeZone.getTimeZone("UTC");

        if (tzTag != null && ("UTC".equalsIgnoreCase(tzTag) || "GMT".equalsIgnoreCase(tzTag))) {
            return closestPastEpochInZone(hour24, minute, second, utcTz, nowMs);
        }
        if (ampm != null && !ampm.isEmpty()) {
            return closestPastEpochInZone(hour24, minute, second, localTz, nowMs);
        }

        long candLocal = closestPastEpochInZone(hour24, minute, second, localTz, nowMs);
        if (localTz.getOffset(nowMs) == 0) {
            return candLocal;
        }

        long candUtc = closestPastEpochInZone(hour24, minute, second, utcTz, nowMs);
        long ageUtc = candUtc > 0L ? (nowMs - candUtc) : Long.MAX_VALUE;
        long ageLocal = candLocal > 0L ? (nowMs - candLocal) : Long.MAX_VALUE;

        // If a casino shows 12-hour local time without AM/PM (e.g. 7:48:23 at 19:54), check PM shift when both UTC & AM are >2h away
        if (rawHour >= 1 && rawHour <= 12
            && ageUtc > 2L * 3600_000L
            && ageLocal > 2L * 3600_000L) {
            int pmHour = (rawHour % 12) + 12;
            long candLocalPm = closestPastEpochInZone(pmHour, minute, second, localTz, nowMs);
            if (candLocalPm > 0L && (nowMs - candLocalPm) < 2L * 3600_000L) {
                return candLocalPm;
            }
        }

        if (candUtc > 0L && candLocal > 0L) {
            return ageUtc <= ageLocal ? candUtc : candLocal;
        }
        return candUtc > 0L ? candUtc : candLocal;
    }

    private static long parsePopupTimeFromLine(String lineText, boolean requireSeconds, long nowMs) {
        if (lineText == null || lineText.isEmpty()) return -1L;
        if (HEX_NOISE_PATTERN.matcher(lineText).find()) return -1L;
        String upper = lineText.toUpperCase(Locale.US);
        if (upper.contains("SHA512") || upper.contains("HASH")) return -1L;

        Matcher mHms = POPUP_TIME_HMS_PATTERN.matcher(lineText);
        if (mHms.find()) {
            try {
                int h = Integer.parseInt(cleanOcrDigits(mHms.group(1)));
                int min = Integer.parseInt(cleanOcrDigits(mHms.group(2)));
                int sec = Integer.parseInt(cleanOcrDigits(mHms.group(3)));
                String ampm = mHms.group(4);
                String tzTag = mHms.group(5);
                long resolved = resolvePopupTimeToDeviceMs(h, min, sec, ampm, tzTag, nowMs);
                if (resolved > 0L) return resolved;
            } catch (NumberFormatException ignored) {
            }
        }

        if (!requireSeconds) {
            Matcher mHm = POPUP_TIME_HM_PATTERN.matcher(lineText);
            if (mHm.find()) {
                try {
                    int h = Integer.parseInt(cleanOcrDigits(mHm.group(1)));
                    int min = Integer.parseInt(cleanOcrDigits(mHm.group(2)));
                    String ampm = mHm.group(3);
                    String tzTag = mHm.group(4);
                    long resolved = resolvePopupTimeToDeviceMs(h, min, 0, ampm, tzTag, nowMs);
                    if (resolved > 0L) return resolved;
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return -1L;
    }

    private boolean scanRoundDetailsPopupForPink(Text visionText) {
        if (visionText == null) return false;

        List<PopupLine> lines = new ArrayList<>();
        boolean hasFairMarker = false;
        PopupLine roundHeaderLine = null;
        PopupLine looseRoundLabelLine = null;
        PopupLine serverSeedLine = null;
        PopupLine resultLabelLine = null;

        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String txt = line.getText();
                if (txt == null) continue;
                String trimmed = txt.trim();
                if (trimmed.isEmpty()) continue;
                Rect box = line.getBoundingBox();
                int left = box != null ? box.left : 0;
                int right = box != null ? box.right : 0;
                int top = box != null ? box.top : 0;
                int centerY = box != null ? box.centerY() : 0;
                int h = box != null ? Math.max(12, box.height()) : 20;
                int mCount = countPopupMultipliersInLine(trimmed);
                PopupLine pl = new PopupLine(trimmed, left, right, top, centerY, h, mCount);
                lines.add(pl);

                if (pl.upper.contains("SERVER SEED")
                    || pl.upper.contains("CLIENT SEED")
                    || pl.upper.contains("COMBINED SHA")
                    || pl.upper.contains("SHA512")
                    || pl.upper.contains("PROVABLY FAIR")) {
                    hasFairMarker = true;
                    if (serverSeedLine == null && pl.upper.contains("SERVER SEED")) {
                        serverSeedLine = pl;
                    }
                }
                if (roundHeaderLine == null
                    && !pl.upper.contains("HISTORY")
                    && POPUP_ROUND_ID_PATTERN.matcher(trimmed).find()) {
                    roundHeaderLine = pl;
                } else if (looseRoundLabelLine == null
                    && !pl.upper.contains("HISTORY")
                    && (pl.upper.equals("ROUND") || pl.upper.startsWith("ROUND "))) {
                    looseRoundLabelLine = pl;
                }
                if (resultLabelLine == null && pl.upper.contains("RESULT")) {
                    resultLabelLine = pl;
                }
            }
        }

        // Only act when Spribe's Round Details / Provably Fair popup is actually open (never trigger on ROUND HISTORY)
        if (!hasFairMarker && roundHeaderLine == null) {
            return false;
        }
        if (roundHeaderLine == null && hasFairMarker) {
            roundHeaderLine = looseRoundLabelLine;
        }

        Collections.sort(lines, (a, b) -> Integer.compare(a.centerY, b.centerY));

        // Identify dimmed background ROUND HISTORY rows (>= 3 multipliers on the same horizontal row)
        int lineCount = lines.size();
        boolean[] isHistoryRow = new boolean[lineCount];
        for (int i = 0; i < lineCount; i++) {
            PopupLine li = lines.get(i);
            if (li.multCount <= 0) continue;
            int rowMultSum = 0;
            for (int j = 0; j < lineCount; j++) {
                PopupLine lj = lines.get(j);
                if (lj.multCount <= 0) continue;
                int tol = Math.max(li.height, lj.height);
                if (Math.abs(li.centerY - lj.centerY) <= tol) {
                    rowMultSum += lj.multCount;
                }
            }
            if (rowMultSum >= 3) {
                isHistoryRow[i] = true;
            }
        }

        final long nowMs = currentTrueUtcMs();

        // 1) Find the round's crash timestamp (preferring HH:mm:ss near ROUND header / above Server Seed)
        long scannedCrashMs = -1L;
        PopupLine timeLine = null;

        if (roundHeaderLine != null) {
            int tol = Math.round(roundHeaderLine.height * 2.2f);
            for (PopupLine pl : lines) {
                if (Math.abs(pl.centerY - roundHeaderLine.centerY) <= tol) {
                    long ts = parsePopupTimeFromLine(pl.text, true, nowMs);
                    if (ts > 0L) {
                        scannedCrashMs = ts;
                        timeLine = pl;
                        break;
                    }
                }
            }
        }
        if (scannedCrashMs <= 0L) {
            for (PopupLine pl : lines) {
                long ts = parsePopupTimeFromLine(pl.text, true, nowMs);
                if (ts > 0L) {
                    scannedCrashMs = ts;
                    timeLine = pl;
                    break;
                }
            }
        }
        if (scannedCrashMs <= 0L) {
            for (PopupLine pl : lines) {
                if (roundHeaderLine != null
                    && Math.abs(pl.centerY - roundHeaderLine.centerY) > Math.round(roundHeaderLine.height * 4.0f)) {
                    continue;
                }
                long ts = parsePopupTimeFromLine(pl.text, false, nowMs);
                if (ts > 0L) {
                    scannedCrashMs = ts;
                    timeLine = pl;
                    break;
                }
            }
        }

        if (scannedCrashMs <= 0L) {
            // Popup is open, pause background history-bar parsing while visible
            return true;
        }

        // 2) Find the round's own multiplier (ignoring dimmed background history rows)
        Double roundOdd = null;

        // Priority A: top header row (ROUND <id>   <odd>   <HH:mm:ss>) — prefer token between round number and time
        if (roundHeaderLine != null || timeLine != null) {
            int anchorY = roundHeaderLine != null ? roundHeaderLine.centerY : timeLine.centerY;
            int anchorH = roundHeaderLine != null ? roundHeaderLine.height : timeLine.height;
            int bandTol = Math.round(anchorH * 1.8f);
            int bestScore = Integer.MAX_VALUE;
            for (int i = 0; i < lineCount; i++) {
                if (isHistoryRow[i]) continue;
                PopupLine pl = lines.get(i);
                int dist = Math.abs(pl.centerY - anchorY);
                if (dist <= bandTol) {
                    Double cand = extractSinglePopupMultiplier(pl.text, true);
                    if (cand != null) {
                        int score = dist;
                        // Strongly prefer the middle slot positioned between ROUND <id> and HH:mm:ss
                        if (roundHeaderLine != null && timeLine != null
                            && roundHeaderLine != timeLine
                            && pl.left >= roundHeaderLine.left
                            && pl.right <= timeLine.right + 16) {
                            score -= 1000;
                        }
                        if (score < bestScore) {
                            bestScore = score;
                            roundOdd = cand;
                        }
                    }
                }
            }
        }

        // Priority B: Result line (e.g., "Result: 14.80x")
        if (roundOdd == null && resultLabelLine != null) {
            int bandTol = Math.round(resultLabelLine.height * 1.8f);
            for (int i = 0; i < lineCount; i++) {
                if (isHistoryRow[i]) continue;
                PopupLine pl = lines.get(i);
                if (Math.abs(pl.centerY - resultLabelLine.centerY) <= bandTol) {
                    Double cand = extractSinglePopupMultiplier(pl.text, false);
                    if (cand != null) {
                        roundOdd = cand;
                        break;
                    }
                }
            }
        }

        // Priority C: standalone multiplier badge inside the modal header/upper section
        if (roundOdd == null) {
            int anchorY = timeLine != null ? timeLine.centerY
                : (roundHeaderLine != null ? roundHeaderLine.centerY : 0);
            int maxY = serverSeedLine != null ? (serverSeedLine.centerY + serverSeedLine.height) : Integer.MAX_VALUE;
            int bestDist = Integer.MAX_VALUE;
            for (int i = 0; i < lineCount; i++) {
                if (isHistoryRow[i]) continue;
                PopupLine pl = lines.get(i);
                if (pl.centerY > maxY) continue;
                Double cand = extractSinglePopupMultiplier(pl.text, false);
                if (cand != null) {
                    int dist = Math.abs(pl.centerY - anchorY);
                    if (dist < bestDist) {
                        bestDist = dist;
                        roundOdd = cand;
                    }
                }
            }
        }

        // Blue round popup: do not track time, just keep background scan paused
        if (roundOdd == null || roundOdd < 2.0) {
            return true;
        }

        final double scannedOdd = roundOdd;
        final long deviceCrashMs = scannedCrashMs;
        final boolean isPinkPopup = scannedOdd >= 10.0;

        // Avoid repeating writes every 750ms while user leaves the exact same popup open
        if (approxEqual(scannedOdd, lastScannedPopupOdd)
            && Math.abs(deviceCrashMs - lastScannedPopupTimeMs) < 1_000L
            && (nowMs - lastScannedPopupAtMs) < 20_000L) {
            return true;
        }
        lastScannedPopupOdd = scannedOdd;
        lastScannedPopupTimeMs = deviceCrashMs;
        lastScannedPopupAtMs = nowMs;

        PinkTrackOutcome pinkOutcome = null;
        synchronized (HISTORY_LOCK) {
            if (isPinkPopup) {
                pinkOutcome = recordTrackedPinkInternalLocked(scannedOdd, deviceCrashMs, true, true);
            } else {
                // Track clicked Purple exact crash time silently (no bottom banner)
                recordTrackedPurpleLocked(scannedOdd, deviceCrashMs, true);
            }
            // Refine timestamp of matching round in nativeHistory (supports older history Pinks too)
            int bestHistIdx = -1;
            long bestHistDt = 6L * 3600_000L;
            for (int i = nativeHistory.size() - 1; i >= 0; i--) {
                if (approxEqual(nativeHistory.get(i), scannedOdd)) {
                    long dt = Math.abs(nativeTimestamps.get(i) - deviceCrashMs);
                    if (dt < bestHistDt) {
                        bestHistDt = dt;
                        bestHistIdx = i;
                    }
                }
            }
            if (bestHistIdx >= 0) {
                nativeTimestamps.set(bestHistIdx, deviceCrashMs);
            }
            lastNativeMutationMs = nowMs;
            saveVaultToDiskLocked();
        }
        if (isPinkPopup) {
            FloatingOverlayPlugin.emitPinkTracked(scannedOdd, deviceCrashMs, true, true);
            showTrackedPinkPopupOutcome(scannedOdd, deviceCrashMs, pinkOutcome);
        } else {
            // Silently refresh Color/Odd/Range with the newly learned exact Purple crash time (never show a Purple timer)
            computeAndRenderNativePrediction();
        }
        return true;
    }

    private static String formatUtcHms(long epochMs) {
        SimpleDateFormat fmt = new SimpleDateFormat("HH:mm:ss", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date(epochMs));
    }

    private void showTrackedPinkPopupOutcome(double pinkOdd, long deviceCrashMs, PinkTrackOutcome outcome) {
        if (pinkOdd < 10.0 || deviceCrashMs <= 0L) return;
        long nowMs = currentTrueUtcMs();
        String pinkClock = formatUtcHms(deviceCrashMs);

        int nextCycleMin = -1;
        long nextTargetMs = -1L;
        for (int m : PINK_CYCLE_MINUTES) {
            long targetMs = deviceCrashMs + (m * 60_000L);
            if (targetMs + 30_000L >= nowMs) {
                nextCycleMin = m;
                nextTargetMs = targetMs;
                break;
            }
        }

        int status = outcome != null ? outcome.status : PINK_TRACK_NEW;
        if (status == PINK_TRACK_VERIFIED_SAME) {
            lastPopupConfirmTitle = String.format(Locale.US, "✓ Verified %.2fx @ %s", pinkOdd, pinkClock);
            lastPopupConfirmDetail = nextCycleMin > 0 && nextTargetMs > 0L
                ? String.format(Locale.US, "Matches · Next Pink: %s", formatUtcHms(nextTargetMs))
                : "Matches Pink crash time";
        } else if (status == PINK_TRACK_UPDATED_FROM_POPUP && outcome != null && outcome.previousCrashTimeMs > 0L) {
            String prevClock = formatUtcHms(outcome.previousCrashTimeMs);
            lastPopupConfirmTitle = String.format(Locale.US, "✓ Updated %.2fx @ %s", pinkOdd, pinkClock);
            lastPopupConfirmDetail = String.format(Locale.US, "From Pink (was %s)", prevClock);
        } else {
            lastPopupConfirmTitle = String.format(Locale.US, "✓ Tracked %.2fx @ %s", pinkOdd, pinkClock);
            lastPopupConfirmDetail = nextCycleMin > 0 && nextTargetMs > 0L
                ? String.format(Locale.US, "Next Pink Time: %s", formatUtcHms(nextTargetMs))
                : "Saved from Pink screen";
        }
        lastPopupConfirmUntilMs = nowMs + 5_000L;
        refreshPinkTimeAlertUi();
    }

    private void showTrackedPinkConfirmation(double pinkOdd, long deviceCrashMs, boolean fromPopup) {
        if (pinkOdd < 10.0 || deviceCrashMs <= 0L) return;
        long nowMs = currentTrueUtcMs();
        String pinkClock = formatUtcHms(deviceCrashMs);

        int nextCycleMin = -1;
        long nextTargetMs = -1L;
        for (int m : PINK_CYCLE_MINUTES) {
            long targetMs = deviceCrashMs + (m * 60_000L);
            if (targetMs + 30_000L >= nowMs) {
                nextCycleMin = m;
                nextTargetMs = targetMs;
                break;
            }
        }

        lastPopupConfirmTitle = String.format(
            Locale.US,
            fromPopup ? "✓ Tracked %.2fx @ %s" : "✓ Pink %.2fx @ %s",
            pinkOdd,
            pinkClock
        );
        if (nextCycleMin > 0 && nextTargetMs > 0L) {
            String nextClock = formatUtcHms(nextTargetMs);
            lastPopupConfirmDetail = String.format(
                Locale.US,
                "Next Pink Time: %s",
                nextClock
            );
        } else {
            lastPopupConfirmDetail = "Click Pink to verify HH:mm:ss";
        }
        lastPopupConfirmUntilMs = nowMs + 4_500L;
        refreshPinkTimeAlertUi();
    }

    private static class ChipRow {
        final List<ChipToken> tokens;
        int avgY;
        int avgH;

        ChipRow(ChipToken first) {
            this.tokens = new ArrayList<>();
            this.tokens.add(first);
            this.avgY = first.centerY;
            this.avgH = first.height;
        }

        void add(ChipToken tok) {
            tokens.add(tok);
            int sumY = 0;
            int sumH = 0;
            for (ChipToken t : tokens) {
                sumY += t.centerY;
                sumH += t.height;
            }
            avgY = sumY / tokens.size();
            avgH = sumH / tokens.size();
        }
    }

    private List<Double> extractHistoryBar(
        Text visionText,
        int maskLeft,
        int maskTop,
        int maskRight,
        int maskBottom
    ) {
        List<ChipToken> tokens = new ArrayList<>();
        List<ChipToken> bareDecimalCandidates = new ArrayList<>();
        // History bar & expanded ROUND HISTORY chips are ~1.2%-2.5% of screen height; giant flying multiplier is ~8%-11%
        int maxChipHeight = Math.max(32, Math.round(captureHeight * 0.048f));

        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                List<Text.Element> elements = line.getElements();
                for (int i = 0; i < elements.size(); i++) {
                    Text.Element el = elements.get(i);
                    Rect box = el.getBoundingBox();
                    if (box == null) continue;
                    int h = box.height();
                    if (h <= 0 || h > maxChipHeight) continue;

                    String txt = el.getText();
                    boolean foundInElement = false;
                    if (txt != null && !txt.isEmpty()) {
                        String compact = txt.trim().replace(" ", "");
                        Matcher fm = MULTIPLIER_FIND_PATTERN.matcher(compact);
                        int matchIdx = 0;
                        int compactLen = Math.max(1, compact.length());
                        while (fm.find()) {
                            Double parsed = parseOcrMultiplier(fm.group(1), false);
                            if (parsed != null) {
                                int estLeft = box.left + Math.round((box.width() * (float) fm.start()) / compactLen) + matchIdx;
                                tokens.add(new ChipToken(parsed, estLeft, box.centerY(), h));
                                foundInElement = true;
                                matchIdx++;
                            }
                        }
                    }
                    if (!foundInElement && i + 1 < elements.size()) {
                        String nextTxt = elements.get(i + 1).getText().trim();
                        if (nextTxt.startsWith("x") || nextTxt.startsWith("X") || nextTxt.startsWith("×")) {
                            Double val = parseOcrMultiplier(txt, false);
                            if (val != null) {
                                tokens.add(new ChipToken(val, box.left, box.centerY(), h));
                                foundInElement = true;
                            }
                        }
                    }
                    // Keep strict 2-decimal candidates (e.g. "14.80") so a Pink chip whose tiny 'x' was dropped on Row 1 is rescued
                    if (!foundInElement && txt != null) {
                        String compact = txt.trim().replace(" ", "");
                        if (STRICT_TWO_DEC_NUM_PATTERN.matcher(compact).matches()) {
                            Double val = parseOcrMultiplier(compact, false);
                            if (val != null) {
                                bareDecimalCandidates.add(new ChipToken(val, box.left, box.centerY(), h));
                            }
                        }
                    }
                }
            }
        }

        if (tokens.size() < 3) return null;

        // Group chips into distinct horizontal rows without merging stacked expanded ROUND HISTORY rows
        List<ChipRow> rows = new ArrayList<>();
        for (ChipToken tok : tokens) {
            boolean placed = false;
            for (ChipRow row : rows) {
                int yTol = Math.max(10, Math.round(row.avgH * 0.85f));
                if (Math.abs(tok.centerY - row.avgY) <= yTol) {
                    row.add(tok);
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                rows.add(new ChipRow(tok));
            }
        }

        // Sort every row strictly left-to-right (deduping overlapping hits) and sort all rows top-to-bottom
        for (ChipRow row : rows) {
            Collections.sort(row.tokens, (a, b) -> Integer.compare(a.left, b.left));
            List<ChipToken> deduped = new ArrayList<>(row.tokens.size());
            for (ChipToken t : row.tokens) {
                if (deduped.isEmpty() || (t.left - deduped.get(deduped.size() - 1).left) >= 6) {
                    deduped.add(t);
                }
            }
            row.tokens.clear();
            row.tokens.addAll(deduped);
        }
        Collections.sort(rows, (a, b) -> Integer.compare(a.avgY, b.avgY));

        // Always anchor on the TOPMOST valid history row (>= 3 chips), NEVER a lower row with more chips
        int anchorIdx = -1;
        for (int r = 0; r < rows.size(); r++) {
            ChipRow row = rows.get(r);
            if (row.tokens.size() < 3) continue;
            // Rescue any bare 2-decimal chip sitting directly on this confirmed history row (handles dropped 'x' on live Pink)
            int rowH = Math.max(10, row.avgH);
            int rowYTol = Math.max(10, Math.round(rowH * 0.85f));
            boolean rescuedAny = false;
            for (ChipToken cand : bareDecimalCandidates) {
                if (Math.abs(cand.centerY - row.avgY) > rowYTol) continue;
                if (cand.height < Math.round(rowH * 0.55f) || cand.height > Math.round(rowH * 1.65f)) continue;
                if (cand.left > Math.round(captureWidth * 0.88f)) continue;
                boolean insideMask = cand.centerY >= (maskTop - 4) && cand.centerY <= (maskBottom + 4)
                    && cand.left >= (maskLeft - 4) && cand.left <= (maskRight + 4);
                if (insideMask) continue;
                boolean overlapsExisting = false;
                for (ChipToken existing : row.tokens) {
                    if (Math.abs(cand.left - existing.left) < 16) {
                        overlapsExisting = true;
                        break;
                    }
                }
                if (!overlapsExisting) {
                    row.tokens.add(cand);
                    rescuedAny = true;
                }
            }
            if (rescuedAny) {
                Collections.sort(row.tokens, (a, b) -> Integer.compare(a.left, b.left));
            }
            int firstLeft = row.tokens.get(0).left;
            // Newest odd in Aviator is always on the left side; reject if our overlay covers the left edge of Row 1
            boolean maskCoversRowY = row.avgY >= (maskTop - 6) && row.avgY <= (maskBottom + 6);
            boolean maskCoversLeftStart = maskCoversRowY && maskLeft < firstLeft && maskRight > 0;
            if (maskCoversLeftStart || firstLeft > Math.round(captureWidth * 0.30f)) {
                return null;
            }
            anchorIdx = r;
            break;
        }
        if (anchorIdx < 0) return null;

        ChipRow anchorRow = rows.get(anchorIdx);
        int anchorH = Math.max(10, anchorRow.avgH);
        int anchorLeft = anchorRow.tokens.get(0).left;
        int prevRowY = anchorRow.avgY;
        int maxRowGap = Math.max(48, Math.round(anchorH * 4.6f));

        List<Double> result = new ArrayList<>();
        for (ChipToken t : anchorRow.tokens) {
            result.add(t.value);
        }

        // If Aviator ROUND HISTORY is expanded, also collect ALL contiguous unoccluded rows below Row 1 in exact order
        for (int r = anchorIdx + 1; r < rows.size(); r++) {
            ChipRow row = rows.get(r);
            int gapY = row.avgY - prevRowY;
            if (gapY > maxRowGap) break;

            // Match chip font size of Row 1 so we never pick up unrelated numbers
            if (row.avgH < Math.round(anchorH * 0.55f) || row.avgH > Math.round(anchorH * 1.65f)) {
                continue;
            }

            // If user positioned floating overlay across this lower row, stop cleanly before occluded chips
            boolean rowOccludedByOverlay = row.avgY >= (maskTop - 6)
                && row.avgY <= (maskBottom + 6)
                && maskRight > anchorLeft
                && maskLeft < captureWidth;
            if (rowOccludedByOverlay) break;

            boolean validContinuationRow = row.tokens.size() >= 2
                || (row.tokens.size() == 1 && Math.abs(row.tokens.get(0).left - anchorLeft) <= Math.max(44, anchorH * 3));
            if (!validContinuationRow) break;

            for (ChipToken t : row.tokens) {
                result.add(t.value);
            }
            prevRowY = row.avgY;
        }

        return result;
    }

    private static boolean approxEqual(double a, double b) {
        return Math.abs(a - b) < 0.006;
    }

    private boolean samePrefix(List<Double> a, List<Double> b, int len) {
        if (a == null || b == null || len <= 0) return false;
        if (a.size() < len || b.size() < len) return false;
        for (int i = 0; i < len; i++) {
            if (!approxEqual(a.get(i), b.get(i))) return false;
        }
        return true;
    }

    private double[] toDoubleArray(List<Double> list) {
        double[] arr = new double[list.size()];
        for (int i = 0; i < list.size(); i++) {
            arr[i] = list.get(i);
        }
        return arr;
    }

    private int countOrderedMatches(List<Double> bar, int barStart, List<Double> prev, int prevStart) {
        int i = barStart;
        int j = prevStart;
        int matches = 0;
        while (i < bar.size() && j < prev.size()) {
            if (approxEqual(bar.get(i), prev.get(j))) {
                matches++;
                i++;
                j++;
            } else if (i + 1 < bar.size() && approxEqual(bar.get(i + 1), prev.get(j))) {
                // One spurious/extra token in bar — skip it
                i++;
            } else if (j + 1 < prev.size() && approxEqual(bar.get(i), prev.get(j + 1))) {
                // One dropped chip from prev — skip it
                j++;
            } else {
                i++;
                j++;
            }
        }
        return matches;
    }

    private void processScannedBar(List<Double> bar) {
        // Confirm stability on leading 2 chips so a flickering rightmost chip never stalls detection
        int debounceLen = Math.min(2, Math.min(bar.size(), pendingBar != null ? pendingBar.size() : bar.size()));
        if (pendingBar != null && samePrefix(bar, pendingBar, debounceLen)) {
            pendingStreak++;
            if (bar.size() >= pendingBar.size()) {
                pendingBar = new ArrayList<>(bar);
            }
        } else {
            pendingBar = new ArrayList<>(bar);
            pendingStreak = 1;
        }

        // Wait for 2 consecutive identical frames (~1.5s) or 1 frame + static screen to eliminate flicker
        if (pendingStreak < 2) return;

        // First lock: sync visible history (single-row OR expanded ROUND HISTORY) into native engine + app
        if (lastConfirmedBar == null) {
            lastConfirmedBar = new ArrayList<>(bar);
            mismatchStreak = 0;
            mergeScannedBarIntoNativeHistory(bar);
            computeAndRenderNativePrediction();
            FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
            return;
        }

        int overlapCompare = Math.min(6, Math.min(bar.size(), lastConfirmedBar.size()));
        if (samePrefix(bar, lastConfirmedBar, overlapCompare)) {
            mismatchStreak = 0;
            // If user opened expanded ROUND HISTORY (e.g. 7 chips -> 25+ chips), absorb ALL newly revealed older history!
            if (bar.size() > lastConfirmedBar.size() + 1) {
                lastConfirmedBar = new ArrayList<>(bar);
                boolean absorbed = mergeScannedBarIntoNativeHistory(bar);
                if (absorbed) {
                    computeAndRenderNativePrediction();
                    FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
                }
            } else if (bar.size() > lastConfirmedBar.size()) {
                lastConfirmedBar = new ArrayList<>(bar);
            }
            return;
        }

        // Drop-tolerant right-shift detection k = 1..5 (handles 1–5 new crashes & consecutive 1.00x in 1-row or expanded mode)
        int detectedShift = -1;
        for (int k = 1; k <= 5; k++) {
            if (k >= bar.size()) break;
            int orderedMatches = countOrderedMatches(bar, k, lastConfirmedBar, 0);
            boolean anchoredAtZero = approxEqual(bar.get(k), lastConfirmedBar.get(0));
            boolean strongMatch = (anchoredAtZero && orderedMatches >= 2)
                || (orderedMatches >= 3);
            if (strongMatch) {
                detectedShift = k;
                break;
            }
        }

        if (detectedShift > 0) {
            int prevSize = lastConfirmedBar.size();
            lastConfirmedBar = new ArrayList<>(bar);
            mismatchStreak = 0;

            // If user also expanded ROUND HISTORY at the same time as a crash, backfill older rounds first (without auto-tracking older Pinks)
            if (bar.size() > prevSize + 3) {
                long nowMs = currentTrueUtcMs();
                double newestLivePinkOdd = -1.0;
                long newestLivePinkTs = 0L;
                List<double[]> livePinks = new ArrayList<>();
                boolean recordedAnyTimedColor = false;
                synchronized (HISTORY_LOCK) {
                    for (int idx = detectedShift - 1; idx >= 0; idx--) {
                        double newOdd = bar.get(idx);
                        long tsMs = nowMs - (idx * 8000L);
                        if (newOdd >= 10.0) {
                            recordTrackedPinkInternalLocked(newOdd, tsMs, true, false);
                            livePinks.add(new double[] { newOdd, (double) tsMs });
                            newestLivePinkOdd = newOdd;
                            newestLivePinkTs = tsMs;
                            recordedAnyTimedColor = true;
                        } else if (newOdd >= 2.0) {
                            recordTrackedPurpleLocked(newOdd, tsMs, true);
                            recordedAnyTimedColor = true;
                        }
                    }
                    if (recordedAnyTimedColor) {
                        saveVaultToDiskLocked();
                    }
                }
                for (double[] lp : livePinks) {
                    FloatingOverlayPlugin.emitPinkTracked(lp[0], (long) lp[1], true, false);
                }
                mergeScannedBarIntoNativeHistory(bar);
                FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
                if (newestLivePinkOdd >= 10.0) {
                    showTrackedPinkConfirmation(newestLivePinkOdd, newestLivePinkTs, false);
                }
            } else {
                // Record newly crashed odd(s) chronologically using true UTC HH:mm:ss, predict natively right away, and notify WebView
                long nowMs = currentTrueUtcMs();
                for (int idx = detectedShift - 1; idx >= 0; idx--) {
                    final double newOdd = bar.get(idx);
                    final long tsMs = nowMs - (idx * 8000L);
                    recordNativeOddAndEmit(newOdd, tsMs);
                }
            }
            computeAndRenderNativePrediction();
            refreshPinkTimeAlertUi();
        } else {
            // If user switched table or scrolled back to live bar, re-anchor cleanly after 2 steady frames
            mismatchStreak++;
            if (mismatchStreak >= 2 && bar.size() >= 3) {
                lastConfirmedBar = new ArrayList<>(bar);
                mismatchStreak = 0;
                mergeScannedBarIntoNativeHistory(bar);
                computeAndRenderNativePrediction();
                refreshPinkTimeAlertUi();
                FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
            }
        }
    }

    private static long estimateRoundDurationMs(double odd) {
        if (odd >= 10.0) return 44000L;
        if (odd >= 2.0) return 20000L;
        return 9000L;
    }

    private static int classifyColorIdx(double odd) {
        if (odd >= 10.0) return 2;
        if (odd >= 2.0) return 1;
        return 0;
    }

    private static String colorNameForIdx(int idx) {
        if (idx == 2) return "Pink";
        if (idx == 1) return "Purple";
        return "Blue";
    }

    private static PinkTrackOutcome recordTrackedPinkInternalLocked(
        double odd,
        long tsMs,
        boolean exactLive,
        boolean fromPopup
    ) {
        if (odd < 10.0 || tsMs <= 0L || !exactLive) {
            return new PinkTrackOutcome(PINK_TRACK_UNCHANGED, 0L);
        }

        if (fromPopup) {
            // Find matching Pink: same odd within 10m OR closest event within 15s (or unverified same odd within 25m)
            int bestIdx = -1;
            long bestDt = Long.MAX_VALUE;
            for (int idx = 0; idx < trackedPinks.size(); idx++) {
                TrackedPink existing = trackedPinks.get(idx);
                long dt = Math.abs(existing.crashTimeMs - tsMs);
                boolean exactOddClose = approxEqual(existing.odd, odd) && dt <= 10L * 60_000L;
                boolean sameInstant = dt <= 15_000L;
                boolean unverifiedEst = !existing.popupVerified && approxEqual(existing.odd, odd) && dt <= 25L * 60_000L;
                if ((exactOddClose || sameInstant || unverifiedEst) && dt < bestDt) {
                    bestDt = dt;
                    bestIdx = idx;
                }
            }
            if (bestIdx >= 0) {
                TrackedPink existing = trackedPinks.get(bestIdx);
                long prevMs = existing.crashTimeMs;
                long existingSec = prevMs / 1000L;
                long popupSec = tsMs / 1000L;
                if (existingSec == popupSec) {
                    trackedPinks.set(bestIdx, new TrackedPink(odd, tsMs, true, true));
                    Collections.sort(trackedPinks, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
                    return new PinkTrackOutcome(PINK_TRACK_VERIFIED_SAME, prevMs);
                }
                // Crash time differs from live estimate — always use the exact time from the Pink click screen
                trackedPinks.set(bestIdx, new TrackedPink(odd, tsMs, true, true));
                Collections.sort(trackedPinks, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
                return new PinkTrackOutcome(PINK_TRACK_UPDATED_FROM_POPUP, prevMs);
            }
            trackedPinks.add(new TrackedPink(odd, tsMs, true, true));
            Collections.sort(trackedPinks, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
            while (trackedPinks.size() > MAX_TRACKED_PINKS) {
                trackedPinks.remove(0);
            }
            return new PinkTrackOutcome(PINK_TRACK_NEW, 0L);
        }

        // Live auto-tracking for newly crashed Pinks (never overwrite a popup-verified timestamp)
        for (int idx = 0; idx < trackedPinks.size(); idx++) {
            TrackedPink existing = trackedPinks.get(idx);
            long dt = Math.abs(existing.crashTimeMs - tsMs);
            boolean sameEvent = dt <= 15_000L || (approxEqual(existing.odd, odd) && dt <= 90_000L);
            if (sameEvent) {
                return new PinkTrackOutcome(PINK_TRACK_UNCHANGED, existing.crashTimeMs);
            }
        }

        trackedPinks.add(new TrackedPink(odd, tsMs, true, false));
        Collections.sort(trackedPinks, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
        while (trackedPinks.size() > MAX_TRACKED_PINKS) {
            trackedPinks.remove(0);
        }
        return new PinkTrackOutcome(PINK_TRACK_NEW, 0L);
    }

    private static void recordTrackedPurpleLocked(double odd, long tsMs, boolean exactLive) {
        if (odd < 2.0 || odd >= 10.0 || tsMs <= 0L) return;

        for (int idx = 0; idx < trackedPurples.size(); idx++) {
            TrackedPurple existing = trackedPurples.get(idx);
            long dt = Math.abs(existing.crashTimeMs - tsMs);
            boolean sameEvent = dt <= 10_000L || (approxEqual(existing.odd, odd) && dt <= 60_000L);
            if (sameEvent) {
                if (!existing.exactLive && exactLive) {
                    trackedPurples.set(idx, new TrackedPurple(odd, tsMs, true));
                    Collections.sort(trackedPurples, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
                }
                return;
            }
        }

        if (exactLive) {
            int bestEstIdx = -1;
            long bestEstDt = 25L * 60_000L;
            for (int idx = 0; idx < trackedPurples.size(); idx++) {
                TrackedPurple existing = trackedPurples.get(idx);
                if (!existing.exactLive && approxEqual(existing.odd, odd)) {
                    long dt = Math.abs(existing.crashTimeMs - tsMs);
                    if (dt <= bestEstDt) {
                        bestEstDt = dt;
                        bestEstIdx = idx;
                    }
                }
            }
            if (bestEstIdx >= 0) {
                trackedPurples.set(bestEstIdx, new TrackedPurple(odd, tsMs, true));
                Collections.sort(trackedPurples, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
                return;
            }
        }

        trackedPurples.add(new TrackedPurple(odd, tsMs, exactLive));
        Collections.sort(trackedPurples, (a, b) -> Long.compare(a.crashTimeMs, b.crashTimeMs));
        while (trackedPurples.size() > MAX_TRACKED_PURPLES) {
            trackedPurples.remove(0);
        }
    }

    private void recordNativeOddAndEmit(double odd, long tsMs) {
        PendingOdd queued;
        boolean isPink = odd >= 10.0;
        boolean isPurple = odd >= 2.0 && odd < 10.0;
        synchronized (HISTORY_LOCK) {
            nativeHistory.add(odd);
            nativeTimestamps.add(tsMs);
            while (nativeHistory.size() > MAX_NATIVE_HISTORY) {
                nativeHistory.remove(0);
                nativeTimestamps.remove(0);
            }
            if (isPink) {
                recordTrackedPinkInternalLocked(odd, tsMs, true, false);
            } else if (isPurple) {
                // Silently record exact live Purple crash timestamp for background time-cycle prediction
                recordTrackedPurpleLocked(odd, tsMs, true);
            }
            queued = new PendingOdd(nextPendingOddId++, odd, tsMs);
            pendingOddsQueue.add(queued);
            while (pendingOddsQueue.size() > 200) {
                pendingOddsQueue.remove(0);
            }
            lastNativeMutationMs = currentTrueUtcMs();
            saveVaultToDiskLocked();
        }
        FloatingOverlayPlugin.emitOddAdded(queued.id, queued.value, queued.timestamp);
        if (isPink) {
            FloatingOverlayPlugin.emitPinkTracked(odd, tsMs, true, false);
            showTrackedPinkConfirmation(odd, tsMs, false);
        } else {
            refreshPinkTimeAlertUi();
        }
    }

    private int indexOfSubsequence(List<Double> haystack, List<Double> needle) {
        if (needle.isEmpty() || needle.size() > haystack.size()) return -1;
        int limit = haystack.size() - needle.size();
        for (int start = limit; start >= 0; start--) {
            boolean match = true;
            for (int j = 0; j < needle.size(); j++) {
                if (!approxEqual(haystack.get(start + j), needle.get(j))) {
                    match = false;
                    break;
                }
            }
            if (match) return start;
        }
        return -1;
    }

    private boolean mergeScannedBarIntoNativeHistory(List<Double> newestFirstBar) {
        if (newestFirstBar == null || newestFirstBar.isEmpty()) return false;
        List<Double> chronoBar = new ArrayList<>(newestFirstBar.size());
        for (int i = newestFirstBar.size() - 1; i >= 0; i--) {
            chronoBar.add(newestFirstBar.get(i));
        }

        synchronized (HISTORY_LOCK) {
            if (nativeHistory.isEmpty()) {
                long now = System.currentTimeMillis();
                long[] estTs = new long[chronoBar.size()];
                long cursor = now;
                for (int i = chronoBar.size() - 1; i >= 0; i--) {
                    estTs[i] = cursor;
                    cursor -= estimateRoundDurationMs(chronoBar.get(i));
                }
                for (int i = 0; i < chronoBar.size(); i++) {
                    double v = chronoBar.get(i);
                    nativeHistory.add(v);
                    nativeTimestamps.add(estTs[i]);
                    // Do NOT auto-track historical Pinks from game history; user must click them to capture exact HH:mm:ss crash time
                    if (v >= 2.0 && v < 10.0) {
                        recordTrackedPurpleLocked(v, estTs[i], false);
                    }
                }
                pendingSyncedBarNewestFirst = new ArrayList<>(newestFirstBar);
                lastNativeMutationMs = System.currentTimeMillis();
                saveVaultToDiskLocked();
                return true;
            }

            // Case 1: Scanned bar is already completely inside nativeHistory (e.g. closing expanded 25 -> 7 rows)
            if (chronoBar.size() >= 2 && indexOfSubsequence(nativeHistory, chronoBar) >= 0) {
                return false;
            }

            // Case 2: Existing nativeHistory is completely inside the expanded scanned bar (e.g. opening 7 -> 25 rows)
            int existingPosInBar = nativeHistory.size() >= 2
                ? indexOfSubsequence(chronoBar, nativeHistory)
                : -1;
            if (existingPosInBar >= 0) {
                int olderCount = existingPosInBar;
                int newerStart = existingPosInBar + nativeHistory.size();
                int newerCount = chronoBar.size() - newerStart;
                if (olderCount == 0 && newerCount == 0) return false;

                if (olderCount > 0) {
                    long oldestExistingTs = nativeTimestamps.get(0);
                    long[] olderTs = new long[olderCount];
                    long cursor = oldestExistingTs;
                    for (int i = olderCount - 1; i >= 0; i--) {
                        cursor -= estimateRoundDurationMs(chronoBar.get(i));
                        olderTs[i] = cursor;
                    }
                    for (int i = 0; i < olderCount; i++) {
                        double v = chronoBar.get(i);
                        nativeHistory.add(i, v);
                        nativeTimestamps.add(i, olderTs[i]);
                        // Historical Pinks are never auto-tracked — click them in game to capture exact crash time
                        if (v >= 2.0 && v < 10.0) {
                            recordTrackedPurpleLocked(v, olderTs[i], false);
                        }
                    }
                }
                if (newerCount > 0) {
                    long now = currentTrueUtcMs();
                    long[] newerTs = new long[newerCount];
                    long cursor = now;
                    for (int i = newerCount - 1; i >= 0; i--) {
                        newerTs[i] = cursor;
                        cursor -= estimateRoundDurationMs(chronoBar.get(newerStart + i));
                    }
                    for (int i = 0; i < newerCount; i++) {
                        double v = chronoBar.get(newerStart + i);
                        nativeHistory.add(v);
                        nativeTimestamps.add(newerTs[i]);
                        if (v >= 2.0 && v < 10.0) {
                            recordTrackedPurpleLocked(v, newerTs[i], i == newerCount - 1);
                        }
                    }
                }
                while (nativeHistory.size() > MAX_NATIVE_HISTORY) {
                    nativeHistory.remove(0);
                    nativeTimestamps.remove(0);
                }
                pendingSyncedBarNewestFirst = new ArrayList<>(newestFirstBar);
                lastNativeMutationMs = System.currentTimeMillis();
                saveVaultToDiskLocked();
                return true;
            }

            // Case 3a: Suffix of nativeHistory overlaps prefix of chronoBar (newer rounds appended at end)
            int maxOverlap = Math.min(nativeHistory.size(), chronoBar.size());
            int suffixOverlap = 0;
            for (int len = maxOverlap; len >= 2; len--) {
                boolean match = true;
                for (int j = 0; j < len; j++) {
                    if (!approxEqual(nativeHistory.get(nativeHistory.size() - len + j), chronoBar.get(j))) {
                        match = false;
                        break;
                    }
                }
                if (match) {
                    suffixOverlap = len;
                    break;
                }
            }

            // Case 3b: Suffix of chronoBar overlaps prefix of nativeHistory (older rounds revealed by expanding history)
            int prefixOverlap = 0;
            for (int len = maxOverlap; len >= 2; len--) {
                boolean match = true;
                for (int j = 0; j < len; j++) {
                    if (!approxEqual(chronoBar.get(chronoBar.size() - len + j), nativeHistory.get(j))) {
                        match = false;
                        break;
                    }
                }
                if (match) {
                    prefixOverlap = len;
                    break;
                }
            }

            if (prefixOverlap > suffixOverlap && prefixOverlap >= 2) {
                int olderCount = chronoBar.size() - prefixOverlap;
                if (olderCount <= 0) return false;
                long oldestExistingTs = nativeTimestamps.get(0);
                long[] olderTs = new long[olderCount];
                long cursor = oldestExistingTs;
                for (int i = olderCount - 1; i >= 0; i--) {
                    cursor -= estimateRoundDurationMs(chronoBar.get(i));
                    olderTs[i] = cursor;
                }
                for (int i = 0; i < olderCount; i++) {
                    double v = chronoBar.get(i);
                    nativeHistory.add(i, v);
                    nativeTimestamps.add(i, olderTs[i]);
                    // Historical Pinks are never auto-tracked — click them in game to capture exact crash time
                    if (v >= 2.0 && v < 10.0) {
                        recordTrackedPurpleLocked(v, olderTs[i], false);
                    }
                }
                while (nativeHistory.size() > MAX_NATIVE_HISTORY) {
                    nativeHistory.remove(0);
                    nativeTimestamps.remove(0);
                }
                pendingSyncedBarNewestFirst = new ArrayList<>(newestFirstBar);
                lastNativeMutationMs = currentTrueUtcMs();
                saveVaultToDiskLocked();
                return true;
            }

            int added = chronoBar.size() - suffixOverlap;
            if (added > 0) {
                long now = currentTrueUtcMs();
                long cursor = now;
                long[] estTs = new long[added];
                for (int i = added - 1; i >= 0; i--) {
                    estTs[i] = cursor;
                    cursor -= estimateRoundDurationMs(chronoBar.get(suffixOverlap + i));
                }
                for (int i = 0; i < added; i++) {
                    double v = chronoBar.get(suffixOverlap + i);
                    nativeHistory.add(v);
                    nativeTimestamps.add(estTs[i]);
                    if (v >= 2.0 && v < 10.0) {
                        recordTrackedPurpleLocked(v, estTs[i], i == added - 1 && added <= 2);
                    }
                }
                while (nativeHistory.size() > MAX_NATIVE_HISTORY) {
                    nativeHistory.remove(0);
                    nativeTimestamps.remove(0);
                }
                pendingSyncedBarNewestFirst = new ArrayList<>(newestFirstBar);
                lastNativeMutationMs = System.currentTimeMillis();
                saveVaultToDiskLocked();
                return true;
            }
            return false;
        }
    }

    private void computeAndRenderNativePrediction() {
        double[] vals;
        long[] ts;
        synchronized (HISTORY_LOCK) {
            int n = nativeHistory.size();
            if (n == 0) return;
            vals = new double[n];
            ts = new long[n];
            for (int i = 0; i < n; i++) {
                vals[i] = nativeHistory.get(i);
                ts[i] = nativeTimestamps.get(i);
            }
        }

        final int n = vals.length;
        final double lastVal = vals[n - 1];
        final String lastColor = colorNameForIdx(classifyColorIdx(lastVal));
        final String afterText = String.format(Locale.US, "After %.2fx (%s)", lastVal, lastColor);

        if (n < 2) {
            renderPredictionToViews(afterText, "Waiting", "--", "Add 2+ odds");
            return;
        }

        int[] colors = new int[n];
        for (int i = 0; i < n; i++) {
            colors[i] = classifyColorIdx(vals[i]);
        }

        // 1. Recency-weighted base & 1st-order Markov probabilities
        double[] baseW = { 1.4, 1.0, 0.35 };
        double[] markovW = { 0.8, 0.6, 0.18 };
        int lastC = colors[n - 1];
        for (int i = 0; i < n; i++) {
            double rec = Math.pow(0.988, n - 1 - i);
            baseW[colors[i]] += rec;
            if (i < n - 1 && colors[i] == lastC) {
                markovW[colors[i + 1]] += rec * 1.4;
            }
        }
        double[] pBase = normalize3(baseW);
        double[] pMarkov = normalize3(markovW);

        // 2. Recency-weighted multi-order Color N-Grams (k = 2..5)
        double[] ngramW = { 0.0, 0.0, 0.0 };
        double ngramTotal = 0.0;
        int maxOrder = Math.min(5, n - 1);
        for (int order = 2; order <= maxOrder; order++) {
            double orderBoost = order * order * 0.65;
            for (int start = 0; start <= n - 1 - order; start++) {
                boolean match = true;
                for (int j = 0; j < order; j++) {
                    if (colors[start + j] != colors[n - order + j]) {
                        match = false;
                        break;
                    }
                }
                if (match) {
                    int nextC = colors[start + order];
                    double rec = Math.pow(0.992, n - 1 - (start + order));
                    double w = orderBoost * rec;
                    ngramW[nextC] += w;
                    ngramTotal += w;
                }
            }
        }
        double[] pNgram = ngramTotal > 0.25 ? normalize3(ngramW) : pMarkov;

        // 3. Block-Mirror Echoes (e.g. historical 4P -> current Purple run echoes toward 4P; same for Blue)
        List<int[]> blocks = new ArrayList<>();
        int runColor = colors[0];
        int runLen = 1;
        for (int i = 1; i < n; i++) {
            if (colors[i] == runColor) {
                runLen++;
            } else {
                blocks.add(new int[] { runColor, runLen });
                runColor = colors[i];
                runLen = 1;
            }
        }
        blocks.add(new int[] { runColor, runLen });

        double[] pMirror = { pBase[0], pBase[1], pBase[2] };
        double mirrorWeight = 0.0;
        int curBlockColor = blocks.get(blocks.size() - 1)[0];
        int curBlockLen = blocks.get(blocks.size() - 1)[1];
        if (curBlockColor != 2 && blocks.size() >= 3) {
            int longerOrEqualEchoes = 0;
            int exactLenEchoes = 0;
            for (int b = 0; b < blocks.size() - 1; b++) {
                if (blocks.get(b)[0] == curBlockColor) {
                    int histLen = blocks.get(b)[1];
                    if (histLen > curBlockLen && histLen >= 2) {
                        longerOrEqualEchoes++;
                    } else if (histLen == curBlockLen && histLen >= 2) {
                        exactLenEchoes++;
                    }
                }
            }
            if (longerOrEqualEchoes > 0 || exactLenEchoes > 0) {
                double continueProb = (longerOrEqualEchoes + 0.6) / (longerOrEqualEchoes + exactLenEchoes + 1.2);
                continueProb = Math.max(0.24, Math.min(0.74, continueProb));
                int otherC = curBlockColor == 1 ? 0 : 1;
                double[] mw = { 0.0, 0.0, 0.0 };
                mw[curBlockColor] = continueProb;
                mw[otherC] = (1.0 - continueProb) * 0.86;
                mw[2] = (1.0 - continueProb) * 0.14;
                pMirror = normalize3(mw);
                mirrorWeight = 0.24;
            }
        }

        // 4. 5–60 Minute Time-Gap Cycles (Pink Priority + Silent Exact Purple Time Tracking)
        double[] pTime = { pBase[0], pBase[1], pBase[2] };
        double timeWeight = 0.0;
        double[] canonicalMins = { 5.0, 10.0, 15.0, 20.0, 25.0, 30.0, 35.0, 40.0, 45.0, 50.0, 55.0, 60.0 };
        final long evalNowMs = Math.max(currentTrueUtcMs(), ts[n - 1]);
        final long evalMinuteIdx = evalNowMs / 60_000L;

        List<TrackedPink> pinkSnap;
        List<TrackedPurple> purpleSnap;
        synchronized (HISTORY_LOCK) {
            pinkSnap = new ArrayList<>(trackedPinks);
            purpleSnap = new ArrayList<>(trackedPurples);
        }

        int lastPinkIdx = -1;
        for (int i = 0; i < n; i++) {
            if (colors[i] == 2) {
                lastPinkIdx = i;
            }
        }
        List<Double> pinkGapsMin = new ArrayList<>();
        for (int pi = 1; pi < pinkSnap.size(); pi++) {
            double g = (pinkSnap.get(pi).crashTimeMs - pinkSnap.get(pi - 1).crashTimeMs) / 60000.0;
            if (g >= 0.8 && g <= 65.0) {
                pinkGapsMin.add(g);
            }
        }
        if (!pinkSnap.isEmpty() && lastPinkIdx >= 0 && (n - 1 - lastPinkIdx) >= 3) {
            long lastTrackedPinkMs = pinkSnap.get(pinkSnap.size() - 1).crashTimeMs;
            double elapsedPinkMin = (evalNowMs - lastTrackedPinkMs) / 60000.0;
            boolean inCanonical = false;
            boolean confirmedRepeat = false;
            for (double cm : canonicalMins) {
                if (Math.abs(elapsedPinkMin - cm) <= 1.35) {
                    inCanonical = true;
                    for (double hg : pinkGapsMin) {
                        if (Math.abs(hg - cm) <= 1.8) {
                            confirmedRepeat = true;
                            break;
                        }
                    }
                }
            }
            if (confirmedRepeat) {
                pTime = new double[] { 0.25, 0.27, 0.48 };
                timeWeight = 0.42;
            } else if (inCanonical && (n - 1 - lastPinkIdx) >= 6) {
                pTime = new double[] { 0.34, 0.34, 0.32 };
                timeWeight = 0.22;
            }
        }

        // Silent Purple Time-Cycle Engine: exact same 5–60m minute-cycle theory as Pink, applied silently to Color/Odd/Range
        List<Double> purpleGapsMin = new ArrayList<>();
        for (int ui = 1; ui < purpleSnap.size(); ui++) {
            double g = (purpleSnap.get(ui).crashTimeMs - purpleSnap.get(ui - 1).crashTimeMs) / 60000.0;
            if (g >= 1.5 && g <= 65.0) {
                purpleGapsMin.add(g);
            }
        }
        int exactPurpleNowCount = 0;
        int exactPurpleNearCount = 0;
        int estPurpleNowCount = 0;
        boolean confirmedPurpleHarmonic = false;
        double purpleCycleLogSum = 0.0;
        int purpleCycleOddCount = 0;

        for (int i = 0; i < purpleSnap.size(); i++) {
            TrackedPurple pu = purpleSnap.get(i);
            long elapsedMs = evalNowMs - pu.crashTimeMs;
            if (elapsedMs < 180_000L || elapsedMs > 62L * 60_000L) continue;

            boolean matchedNow = false;
            boolean matchedNear = false;
            for (int m : PINK_CYCLE_MINUTES) {
                long targetMs = pu.crashTimeMs + (m * 60_000L);
                long targetMinuteIdx = targetMs / 60_000L;
                long targetMinStartMs = targetMinuteIdx * 60_000L;
                long targetMinEndMs = Math.max(targetMinStartMs + 59_999L, targetMs + 15_000L);

                boolean isNow = (evalMinuteIdx == targetMinuteIdx)
                    || (evalNowMs >= targetMinStartMs && evalNowMs <= targetMinEndMs);
                long secToStart = Math.round((targetMinStartMs - evalNowMs) / 1000.0);
                boolean isNear = !isNow && secToStart > 0L && secToStart <= 45L;
                if (!isNow && !isNear) continue;

                // Skip if a newer Purple already landed inside this target minute window
                boolean alreadySatisfied = false;
                for (int j = i + 1; j < purpleSnap.size(); j++) {
                    long newerTs = purpleSnap.get(j).crashTimeMs;
                    if (newerTs >= targetMinStartMs && newerTs <= targetMinEndMs && newerTs <= evalNowMs) {
                        alreadySatisfied = true;
                        break;
                    }
                }
                if (alreadySatisfied) continue;

                if (isNow) {
                    matchedNow = true;
                    for (double hg : purpleGapsMin) {
                        if (Math.abs(hg - m) <= 1.35) {
                            confirmedPurpleHarmonic = true;
                            break;
                        }
                    }
                } else {
                    matchedNear = true;
                }
            }
            if (matchedNow) {
                if (pu.exactLive) {
                    exactPurpleNowCount++;
                } else {
                    estPurpleNowCount++;
                }
                purpleCycleLogSum += Math.log(Math.max(2.0, Math.min(9.99, pu.odd)));
                purpleCycleOddCount++;
            } else if (matchedNear && pu.exactLive) {
                exactPurpleNearCount++;
                purpleCycleLogSum += Math.log(Math.max(2.0, Math.min(9.99, pu.odd)));
                purpleCycleOddCount++;
            }
        }

        double[] pPurpleTime = { pBase[0], pBase[1], pBase[2] };
        double purpleTimeWeight = 0.0;
        if (exactPurpleNowCount >= 2 || (exactPurpleNowCount >= 1 && confirmedPurpleHarmonic)) {
            pPurpleTime = new double[] { 0.22, 0.68, 0.10 };
            purpleTimeWeight = timeWeight > 0.0 ? 0.14 : 0.34;
        } else if (exactPurpleNowCount >= 1) {
            pPurpleTime = new double[] { 0.27, 0.62, 0.11 };
            purpleTimeWeight = timeWeight > 0.0 ? 0.10 : 0.26;
        } else if (exactPurpleNearCount >= 1 || estPurpleNowCount >= 1) {
            pPurpleTime = new double[] { 0.34, 0.56, 0.10 };
            purpleTimeWeight = timeWeight > 0.0 ? 0.06 : 0.17;
        }

        // 5. Recent 10-round Color-RSI / Post-Pink technical balance
        int recentWin = Math.min(10, n);
        int recentBlues = 0;
        int recentPurples = 0;
        for (int i = n - recentWin; i < n; i++) {
            if (colors[i] == 0) recentBlues++;
            else if (colors[i] == 1) recentPurples++;
        }
        double[] pTech = { pBase[0], pBase[1], pBase[2] };
        if (lastC == 2) {
            pTech = new double[] { 0.56, 0.37, 0.07 };
        } else if (recentBlues >= 7) {
            pTech = new double[] { 0.36, 0.52, 0.12 };
        } else if (recentPurples >= 6) {
            pTech = new double[] { 0.58, 0.34, 0.08 };
        }

        // Blend experts smoothly
        double wMarkov = 0.24;
        double wNgram = ngramTotal > 0.25 ? 0.28 : 0.10;
        double wTech = 0.16;
        double wBase = Math.max(0.08, 1.0 - wMarkov - wNgram - wTech - mirrorWeight - timeWeight - purpleTimeWeight);
        double[] blended = new double[3];
        for (int c = 0; c < 3; c++) {
            blended[c] = wBase * pBase[c]
                + wMarkov * pMarkov[c]
                + wNgram * pNgram[c]
                + wTech * pTech[c]
                + mirrorWeight * pMirror[c]
                + timeWeight * pTime[c]
                + purpleTimeWeight * pPurpleTime[c];
        }
        blended = normalize3(blended);

        int winColor = 0;
        if (blended[1] > blended[winColor]) winColor = 1;
        if (blended[2] > blended[winColor]) winColor = 2;

        // Calibrate dynamic point odd & range from recency-weighted bucket + local volatility + confidence
        double logSum = 0.0;
        double wSum = 0.0;
        int startIdx = Math.max(0, n - 120);
        for (int i = startIdx; i < n; i++) {
            if (colors[i] == winColor) {
                double recW = Math.pow(0.955, n - 1 - i);
                double clamped = Math.min(40.0, vals[i]);
                logSum += Math.log(clamped) * recW;
                wSum += recW;
            }
        }
        double geoMean = wSum > 0.0 ? Math.exp(logSum / wSum) : (winColor == 0 ? 1.42 : (winColor == 1 ? 3.20 : 13.80));
        if (winColor == 1 && purpleCycleOddCount > 0) {
            double cycleGeo = Math.exp(purpleCycleLogSum / purpleCycleOddCount);
            geoMean = Math.exp(0.75 * Math.log(geoMean) + 0.25 * Math.log(cycleGeo));
        }

        // Recent 8-round log volatility for adaptive band width & responsive round-to-round point estimate
        int volWin = Math.min(8, n);
        double vLogMean = 0.0;
        for (int i = n - volWin; i < n; i++) {
            vLogMean += Math.log(Math.min(35.0, vals[i]));
        }
        vLogMean /= volWin;
        double vVar = 0.0;
        for (int i = n - volWin; i < n; i++) {
            double d = Math.log(Math.min(35.0, vals[i])) - vLogMean;
            vVar += d * d;
        }
        double recentVol = Math.sqrt(vVar / Math.max(1, volWin));
        double winProb = blended[winColor];
        double volScale = Math.max(0.85, Math.min(1.22, 0.90 + recentVol * 0.22));
        double lastNudge = 1.0 + Math.max(-0.07, Math.min(0.07, (Math.log(Math.min(20.0, lastVal)) - vLogMean) * 0.08));

        double pointOdd;
        double rangeLow;
        double rangeHigh;
        if (winColor == 0) {
            pointOdd = geoMean * (0.94 + (1.0 - winProb) * 0.14) * lastNudge;
            pointOdd = Math.max(1.12, Math.min(1.94, pointOdd));
            rangeLow = 1.00;
            rangeHigh = Math.max(2.25, Math.min(3.95, pointOdd * (1.85 + (1.0 - winProb) * 0.55) * volScale));
        } else if (winColor == 1) {
            pointOdd = geoMean * (0.92 + winProb * 0.18) * lastNudge;
            pointOdd = Math.max(2.12, Math.min(7.20, pointOdd));
            rangeLow = Math.max(1.15, Math.min(2.15, pointOdd * (0.44 + winProb * 0.12)));
            rangeHigh = Math.max(pointOdd + 1.35, Math.min(9.20, pointOdd * (1.72 + recentVol * 0.30)));
        } else {
            pointOdd = geoMean * (0.94 + winProb * 0.16);
            pointOdd = Math.max(10.25, Math.min(28.50, pointOdd));
            rangeLow = Math.max(2.20, Math.min(6.50, pointOdd * 0.34));
            rangeHigh = Math.max(pointOdd + 4.50, Math.min(48.00, pointOdd * (1.50 + recentVol * 0.25)));
        }

        String predColorName = colorNameForIdx(winColor);
        String pointStr = String.format(Locale.US, "%.2fx", pointOdd);
        String rangeStr = String.format(Locale.US, "%.2fx – %.2fx", rangeLow, rangeHigh);
        renderPredictionToViews(afterText, predColorName, pointStr, rangeStr);
    }

    private static double[] normalize3(double[] w) {
        double sum = w[0] + w[1] + w[2];
        if (sum <= 1e-9) return new double[] { 0.50, 0.40, 0.10 };
        return new double[] { w[0] / sum, w[1] / sum, w[2] / sum };
    }

    private void renderPredictionToViews(
        final String afterText,
        final String colorLabel,
        final String pointText,
        final String rangeText
    ) {
        mainHandler.post(() -> {
            if (lastOddTextView != null && afterText != null) {
                lastOddTextView.setText(afterText);
                if (afterText.contains("(Pink)")) {
                    lastOddTextView.setTextColor(Color.parseColor("#F472B6"));
                } else if (afterText.contains("(Purple)")) {
                    lastOddTextView.setTextColor(Color.parseColor("#C084FC"));
                } else if (afterText.contains("(Blue)")) {
                    lastOddTextView.setTextColor(Color.parseColor("#38BDF8"));
                } else {
                    lastOddTextView.setTextColor(Color.parseColor("#94A3B8"));
                }
            }
            if (colorTextView != null && colorLabel != null) {
                colorTextView.setText(colorLabel);
                colorTextView.setTextColor(getColorHexForLabel(colorLabel, false));
            }
            if (pointTextView != null && pointText != null) {
                pointTextView.setText(pointText);
            }
            if (rangeTextView != null && rangeText != null) {
                rangeTextView.setText(rangeText);
                rangeTextView.setTextColor(getColorHexForLabel(colorLabel, true));
            }
            applyCurrentResponsiveSizing();
        });
        refreshPinkTimeAlertUi();
    }

    private void refreshPinkTimeAlertUi() {
        final List<TrackedPink> snapshot;
        synchronized (HISTORY_LOCK) {
            if (trackedPinks.isEmpty()) {
                snapshot = null;
            } else {
                snapshot = new ArrayList<>(trackedPinks);
            }
        }

        final long nowMs = currentTrueUtcMs();
        final long nowMinuteIdx = nowMs / 60_000L;
        TrackedPink bestPink = null;
        int bestCycleMin = 0;
        long bestTargetMs = 0L;
        long bestWaitSec = Long.MAX_VALUE;
        boolean bestIsNow = false;
        int alignedPinkCount = 0;

        if (snapshot != null) {
            for (int i = 0; i < snapshot.size(); i++) {
                TrackedPink p = snapshot.get(i);
                long elapsedMs = nowMs - p.crashTimeMs;
                if (elapsedMs < 180_000L || elapsedMs > 62L * 60_000L) continue;

                boolean thisPinkMatched = false;
                for (int m : PINK_CYCLE_MINUTES) {
                    long targetMs = p.crashTimeMs + (m * 60_000L);
                    long targetMinuteIdx = targetMs / 60_000L;
                    long targetMinStartMs = targetMinuteIdx * 60_000L;
                    long targetMinEndMs = Math.max(targetMinStartMs + 59_999L, targetMs + 15_000L);

                    boolean isNow = (nowMinuteIdx == targetMinuteIdx)
                        || (nowMs >= targetMinStartMs && nowMs <= targetMinEndMs);
                    long secToStart = Math.round((targetMinStartMs - nowMs) / 1000.0);
                    boolean isNear = !isNow && secToStart > 0L && secToStart <= PINK_NEAR_LEAD_SEC;
                    if (!isNow && !isNear) {
                        continue;
                    }

                    // If a newer Pink already hit inside this target minute window, mark it fulfilled
                    boolean alreadySatisfied = false;
                    for (int j = i + 1; j < snapshot.size(); j++) {
                        long newerTs = snapshot.get(j).crashTimeMs;
                        if (newerTs >= targetMinStartMs && newerTs <= targetMinEndMs && newerTs <= nowMs) {
                            alreadySatisfied = true;
                            break;
                        }
                    }
                    if (alreadySatisfied) continue;

                    thisPinkMatched = true;
                    long distSec = isNow ? Math.abs(Math.round((targetMs - nowMs) / 1000.0)) : secToStart;
                    boolean better = false;
                    if (bestPink == null) {
                        better = true;
                    } else if (p.exactLive != bestPink.exactLive) {
                        better = p.exactLive;
                    } else if (isNow != bestIsNow) {
                        better = isNow;
                    } else if (distSec < bestWaitSec) {
                        better = true;
                    }
                    if (better) {
                        bestPink = p;
                        bestCycleMin = m;
                        bestTargetMs = targetMs;
                        bestWaitSec = distSec;
                        bestIsNow = isNow;
                    }
                }
                if (thisPinkMatched) {
                    alignedPinkCount++;
                }
            }
        }

        final TrackedPink activePink = bestPink;
        final long activeTargetMs = bestTargetMs;
        final long activeWaitSec = bestWaitSec;
        final boolean activeIsNow = bestIsNow;
        final int activeAligned = alignedPinkCount;

        final boolean showPopupConfirm = !activeIsNow
            && lastPopupConfirmUntilMs > nowMs
            && lastPopupConfirmTitle != null;
        final String confirmTitle = lastPopupConfirmTitle;
        final String confirmDetail = lastPopupConfirmDetail;

        mainHandler.post(() -> {
            if (pinkAlertContainer == null || pinkAlertDivider == null
                || pinkAlertTitleView == null || pinkAlertDetailView == null) {
                return;
            }
            if (showPopupConfirm) {
                pinkAlertContainer.setBackground(roundedBg("#2E1065", "#EC4899", 8));
                pinkAlertTitleView.setTextColor(Color.parseColor("#F472B6"));
                pinkAlertDetailView.setTextColor(Color.parseColor("#FDF2F8"));
                pinkAlertTitleView.setText(confirmTitle);
                pinkAlertDetailView.setText(confirmDetail != null ? confirmDetail : "");
                if (pinkAlertContainer.getVisibility() != View.VISIBLE) {
                    pinkAlertDivider.setVisibility(View.VISIBLE);
                    pinkAlertContainer.setVisibility(View.VISIBLE);
                }
                applyCurrentResponsiveSizing();
                return;
            }
            if (activePink == null) {
                boolean wasVisible = pinkAlertContainer.getVisibility() == View.VISIBLE;
                if (pinkAlertContainer.getVisibility() != View.GONE) {
                    pinkAlertDivider.setVisibility(View.GONE);
                    pinkAlertContainer.setVisibility(View.GONE);
                }
                if (wasVisible) {
                    applyCurrentResponsiveSizing();
                }
                return;
            }

            // Format tracked Pink crash time and Pink Time in true Universal Time HH:mm:ss
            String pinkClock = formatUtcHms(activePink.crashTimeMs);
            String targetClock = formatUtcHms(activeTargetMs);
            String multiTag = activeAligned >= 2 ? (" · x" + activeAligned) : "";
            String srcPrefix = "";
            String titleStr;
            String detailStr;

            if (activeIsNow) {
                titleStr = String.format(
                    Locale.US,
                    "★ Pink Time %s NOW%s",
                    targetClock,
                    multiTag
                );
                detailStr = String.format(
                    Locale.US,
                    "Pink will come · %s%s (%.2fx)",
                    srcPrefix,
                    pinkClock,
                    activePink.odd
                );
                pinkAlertContainer.setBackground(roundedBg("#500724", "#EC4899", 8));
                pinkAlertTitleView.setTextColor(Color.parseColor("#F472B6"));
                pinkAlertDetailView.setTextColor(Color.parseColor("#FDF2F8"));
            } else {
                long waitSec = Math.max(1L, activeWaitSec);
                long minsPart = waitSec / 60L;
                long secsPart = waitSec % 60L;
                titleStr = String.format(
                    Locale.US,
                    "● Pink Time %s in %d:%02d%s",
                    targetClock,
                    minsPart,
                    secsPart,
                    multiTag
                );
                detailStr = String.format(
                    Locale.US,
                    "From Pink @ %s%s (%.2fx)",
                    srcPrefix,
                    pinkClock,
                    activePink.odd
                );
                pinkAlertContainer.setBackground(roundedBg("#3B0764", "#EC4899", 8));
                pinkAlertTitleView.setTextColor(Color.parseColor("#F9A8D4"));
                pinkAlertDetailView.setTextColor(Color.parseColor("#FCE7F3"));
            }

            pinkAlertTitleView.setText(titleStr);
            pinkAlertDetailView.setText(detailStr);
            if (pinkAlertContainer.getVisibility() != View.VISIBLE) {
                pinkAlertDivider.setVisibility(View.VISIBLE);
                pinkAlertContainer.setVisibility(View.VISIBLE);
            }
            applyCurrentResponsiveSizing();
        });
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private GradientDrawable roundedBg(String fillHex, String strokeHex, int radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(Color.parseColor(fillHex));
        gd.setCornerRadius(dp(radiusDp));
        gd.setStroke(dp(1), Color.parseColor(strokeHex));
        return gd;
    }

    private void setOverlayFocusable(boolean focusable) {
        if (windowManager == null || rootContainer == null || layoutParams == null) return;
        if (this.isFocusable == focusable) return;
        this.isFocusable = focusable;
        if (focusable) {
            layoutParams.flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH;
        } else {
            layoutParams.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL;
        }
        try {
            windowManager.updateViewLayout(rootContainer, layoutParams);
        } catch (Exception ignored) {
        }
    }

    private void loadSavedOverlaySize() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_VAULT, Context.MODE_PRIVATE);
            int savedW = prefs.getInt(KEY_OVERLAY_WIDTH_DP, DEFAULT_OVERLAY_WIDTH_DP);
            int savedH = prefs.getInt(KEY_OVERLAY_HEIGHT_DP, 0);
            DisplayMetrics dm = getResources().getDisplayMetrics();
            float density = dm.density > 0f ? dm.density : 1f;
            int maxW = Math.max(DEFAULT_OVERLAY_WIDTH_DP, Math.round(dm.widthPixels / density) - 12);
            int maxH = Math.max(240, Math.round(dm.heightPixels / density) - 56);
            expandedWidthDp = Math.max(MIN_OVERLAY_WIDTH_DP, Math.min(maxW, savedW));
            expandedHeightDp = savedH > 0 ? Math.max(MIN_OVERLAY_HEIGHT_DP, Math.min(maxH, savedH)) : 0;
        } catch (Exception ignored) {
            expandedWidthDp = DEFAULT_OVERLAY_WIDTH_DP;
            expandedHeightDp = 0;
        }
    }

    private void saveOverlaySize() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_VAULT, Context.MODE_PRIVATE);
            prefs.edit()
                .putInt(KEY_OVERLAY_WIDTH_DP, expandedWidthDp)
                .putInt(KEY_OVERLAY_HEIGHT_DP, expandedHeightDp)
                .apply();
        } catch (Exception ignored) {
        }
    }

    private int scaledDp(float baseDp, float scale, int minDp) {
        return Math.max(dp(minDp), dp(Math.round(baseDp * scale)));
    }

    private float clampFloat(float v, float min, float max) {
        return Math.max(min, Math.min(max, v));
    }

    private float measureTextPx(TextView tv, float sizeDp) {
        if (tv == null) return 0f;
        CharSequence cs = tv.getText();
        if (cs == null || cs.length() == 0) return 0f;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float density = dm.density > 0f ? dm.density : 1f;
        Paint probe = new Paint(tv.getPaint());
        probe.setTextSize(sizeDp * density);
        return probe.measureText(cs.toString());
    }

    private void setFittedTextSizeDp(TextView tv, float desiredDp, float minDp, int maxWidthPx) {
        if (tv == null) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float density = dm.density > 0f ? dm.density : 1f;
        float chosenDp = Math.max(minDp, desiredDp);
        CharSequence cs = tv.getText();
        if (maxWidthPx > 0 && cs != null && cs.length() > 0) {
            Paint probe = new Paint(tv.getPaint());
            String str = cs.toString();
            while (chosenDp > minDp) {
                probe.setTextSize(chosenDp * density);
                if (probe.measureText(str) <= maxWidthPx) {
                    break;
                }
                chosenDp = Math.max(minDp, chosenDp - 0.35f);
            }
        }
        tv.setTextSize(TypedValue.COMPLEX_UNIT_DIP, chosenDp);
    }

    private void applyCurrentResponsiveSizing() {
        if (layoutParams == null || rootContainer == null || isCollapsed) return;
        int effW = layoutParams.width > 0 ? layoutParams.width : dp(expandedWidthDp);
        int effH = (expandedHeightDp > 0 && layoutParams.height > 0) ? layoutParams.height : 0;
        applyResponsiveOverlaySizing(effW, effH);
    }

    private void applyResponsiveOverlaySizing(int widthPx, int heightPx) {
        if (rootContainer == null || headerBar == null || bodyContainer == null) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        float density = dm.density > 0f ? dm.density : 1f;
        float wDp = widthPx > 0 ? (widthPx / density) : expandedWidthDp;
        boolean pinkVisible = pinkAlertContainer != null && pinkAlertContainer.getVisibility() == View.VISIBLE;

        float wScale = clampFloat(wDp / 260f, 0.72f, 1.65f);
        float headerScale = clampFloat(wDp / 260f, 0.72f, 1.32f);
        float hDpRaw = heightPx > 0 ? (heightPx / density) : 0f;
        float headerVScale = heightPx > 0
            ? clampFloat(Math.min(headerScale, hDpRaw / 185f), 0.60f, 1.25f)
            : headerScale;

        int hPadL = scaledDp(9f, headerScale, 5);
        int hPadR = scaledDp(6f, headerScale, 4);
        int hPadV = scaledDp(7f, headerVScale, 3);
        headerBar.setPadding(hPadL, hPadV, hPadR, hPadV);

        float titleDp = 11.8f * headerScale;
        float clockDp = 9.8f * headerScale;
        float autoDp = 9.8f * headerScale;
        float iconDp = 10.8f * headerScale;

        int clockPadH = scaledDp(5f, headerScale, 3);
        int clockPadV = scaledDp(2f, headerVScale, 1);
        int clockMarginL = scaledDp(5f, headerScale, 2);
        int clockMarginR = scaledDp(4f, headerScale, 2);
        int autoPadH = scaledDp(6f, headerScale, 4);
        int autoPadV = scaledDp(3f, headerVScale, 1);
        int autoMarginR = scaledDp(3f, headerScale, 1);
        int btnPadH = scaledDp(5f, headerScale, 3);
        int btnPadV = scaledDp(3f, headerVScale, 1);

        if (headerClockView != null) {
            headerClockView.setPadding(clockPadH, clockPadV, clockPadH, clockPadV);
            if (headerClockView.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams clp = (LinearLayout.LayoutParams) headerClockView.getLayoutParams();
                clp.setMargins(clockMarginL, 0, clockMarginR, 0);
                headerClockView.setLayoutParams(clp);
            }
        }
        if (autoBtn != null) {
            autoBtn.setPadding(autoPadH, autoPadV, autoPadH, autoPadV);
            if (autoBtn.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams alp = (LinearLayout.LayoutParams) autoBtn.getLayoutParams();
                alp.setMargins(0, 0, autoMarginR, 0);
                autoBtn.setLayoutParams(alp);
            }
        }
        for (TextView btn : new TextView[] { openBtn, toggleBtn, closeBtn }) {
            if (btn != null) {
                btn.setPadding(btnPadH, btnPadV, btnPadH, btnPadV);
            }
        }

        // Measure total header content width so Aviator, Clock, Auto, App, -, X never clip or truncate
        float availHeaderPx = Math.max(dp(140), (wDp * density) - hPadL - hPadR - dp(4));
        float fixedHeaderPadPx = (clockPadH * 2) + clockMarginL + clockMarginR
            + (autoPadH * 2) + autoMarginR + (btnPadH * 6);
        float textWidthSumPx = measureTextPx(headerTitle, titleDp)
            + measureTextPx(headerClockView, clockDp)
            + measureTextPx(autoBtn, autoDp)
            + measureTextPx(openBtn, iconDp)
            + measureTextPx(toggleBtn, iconDp)
            + measureTextPx(closeBtn, iconDp);
        float availTextPx = Math.max(dp(60), availHeaderPx - fixedHeaderPadPx);
        float headerFit = (textWidthSumPx > availTextPx && textWidthSumPx > 0f)
            ? clampFloat((availTextPx / textWidthSumPx) * 0.97f, 0.58f, 1.0f)
            : 1.0f;

        if (headerTitle != null) {
            headerTitle.setTextSize(TypedValue.COMPLEX_UNIT_DIP, Math.max(7.2f, titleDp * headerFit));
        }
        if (headerClockView != null) {
            headerClockView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, Math.max(6.4f, clockDp * headerFit));
        }
        if (autoBtn != null) {
            autoBtn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, Math.max(6.4f, autoDp * headerFit));
        }
        for (TextView btn : new TextView[] { openBtn, toggleBtn, closeBtn }) {
            if (btn != null) {
                btn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, Math.max(7.0f, iconDp * headerFit));
            }
        }

        // Adapt resize handles so touch area stays responsive while freeing space when compressed
        int rightHandleW = scaledDp(11f, wScale, 9);
        if (rightEdgeHandle != null && rightEdgeHandle.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            LinearLayout.LayoutParams rlp = (LinearLayout.LayoutParams) rightEdgeHandle.getLayoutParams();
            rlp.width = rightHandleW;
            rightEdgeHandle.setLayoutParams(rlp);
        }
        int bottomBarH = heightPx > 0
            ? scaledDp(16f, clampFloat(hDpRaw / 220f, 0.68f, 1.15f), 11)
            : scaledDp(16f, wScale, 12);
        if (bottomResizeRow != null && bottomResizeRow.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            LinearLayout.LayoutParams brp = (LinearLayout.LayoutParams) bottomResizeRow.getLayoutParams();
            brp.height = bottomBarH;
            bottomResizeRow.setLayoutParams(brp);
        }
        if (bottomVerticalHandle != null && bottomVerticalHandle.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            LinearLayout.LayoutParams bvh = (LinearLayout.LayoutParams) bottomVerticalHandle.getLayoutParams();
            bvh.height = bottomBarH;
            bottomVerticalHandle.setLayoutParams(bvh);
        }
        if (cornerGrip != null && cornerGrip.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            LinearLayout.LayoutParams cgp = (LinearLayout.LayoutParams) cornerGrip.getLayoutParams();
            cgp.width = scaledDp(26f, wScale, 20);
            cgp.height = bottomBarH;
            cornerGrip.setLayoutParams(cgp);
        }

        // Compute true available body height so ALL sections (including Pink Notify) fit with zero clipping
        float estHeaderDp = (titleDp * headerFit * 1.25f) + ((hPadV * 2f) / density);
        float estBottomDp = bottomBarH / density;
        float hScale;
        if (heightPx > 0) {
            float availBodyDp = Math.max(76f, hDpRaw - estHeaderDp - estBottomDp - 2f);
            float naturalBodyDp = pinkVisible ? 208f : 146f;
            hScale = clampFloat(availBodyDp / naturalBodyDp, 0.45f, 2.25f);
        } else {
            hScale = clampFloat(wScale, 0.72f, 1.55f);
        }

        float fontScale = clampFloat(Math.min(wScale * 1.12f, hScale * 1.10f), 0.50f, 1.75f);
        float cardGapScale = clampFloat(hScale, 0.44f, 2.25f);
        float inputHScale = clampFloat(hScale, 0.52f, 1.65f);

        int bodyPadL = scaledDp(10f, wScale, 4);
        int bodyPadR = scaledDp(4f, wScale, 2);
        int bodyPadT = scaledDp(8f, cardGapScale, 2);
        int bodyPadB = scaledDp(5f, cardGapScale, 2);
        bodyContainer.setPadding(bodyPadL, bodyPadT, bodyPadR, bodyPadB);

        int inputHeightPx = scaledDp(34f, inputHScale, 19);
        int addBtnWidthPx = scaledDp(54f, clampFloat(wScale, 0.74f, 1.32f), 38);
        int inputGapPx = scaledDp(6f, wScale, 4);
        if (oddInput != null) {
            oddInput.setTextSize(TypedValue.COMPLEX_UNIT_DIP, clampFloat(11.8f * fontScale, 7.2f, 18.0f));
            oddInput.setPadding(scaledDp(9f, wScale, 5), 0, scaledDp(9f, wScale, 5), 0);
            if (oddInput.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams ilp = (LinearLayout.LayoutParams) oddInput.getLayoutParams();
                ilp.height = inputHeightPx;
                ilp.setMargins(0, 0, inputGapPx, 0);
                oddInput.setLayoutParams(ilp);
            }
        }
        if (addBtn != null) {
            addBtn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, clampFloat(11.0f * fontScale, 7.0f, 16.5f));
            addBtn.setPadding(scaledDp(6f, wScale, 3), 0, scaledDp(6f, wScale, 3), 0);
            if (addBtn.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams blp = (LinearLayout.LayoutParams) addBtn.getLayoutParams();
                blp.width = addBtnWidthPx;
                blp.height = inputHeightPx;
                addBtn.setLayoutParams(blp);
            }
        }

        int predPadH = scaledDp(10f, wScale, 5);
        int predPadV = scaledDp(7f, cardGapScale, 2);
        int predTopMargin = scaledDp(7f, cardGapScale, 2);
        if (predCard != null) {
            predCard.setPadding(predPadH, predPadV, predPadH, predPadV);
            if (predCard.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams clp = (LinearLayout.LayoutParams) predCard.getLayoutParams();
                clp.setMargins(0, predTopMargin, 0, 0);
                predCard.setLayoutParams(clp);
            }
        }

        if (lastOddTextView != null) {
            lastOddTextView.setPadding(0, 0, 0, scaledDp(5f, cardGapScale, 1));
        }
        if (colorOddRow != null) {
            int rowPadV = scaledDp(6f, cardGapScale, 1);
            colorOddRow.setPadding(0, rowPadV, 0, rowPadV);
        }
        if (rangeRow != null) {
            rangeRow.setPadding(0, scaledDp(6f, cardGapScale, 1), 0, 0);
        }
        if (pinkAlertDivider != null && pinkAlertDivider.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            LinearLayout.LayoutParams pdl = (LinearLayout.LayoutParams) pinkAlertDivider.getLayoutParams();
            pdl.setMargins(0, scaledDp(6f, cardGapScale, 2), 0, 0);
            pinkAlertDivider.setLayoutParams(pdl);
        }
        int pinkPadH = scaledDp(8f, wScale, 4);
        int pinkPadV = scaledDp(5f, cardGapScale, 2);
        if (pinkAlertContainer != null && pinkAlertContainer.getLayoutParams() instanceof LinearLayout.LayoutParams) {
            pinkAlertContainer.setPadding(pinkPadH, pinkPadV, pinkPadH, pinkPadV);
            LinearLayout.LayoutParams pbl = (LinearLayout.LayoutParams) pinkAlertContainer.getLayoutParams();
            pbl.setMargins(0, scaledDp(5f, cardGapScale, 2), 0, 0);
            pinkAlertContainer.setLayoutParams(pbl);
        }
        if (pinkAlertDetailView != null) {
            pinkAlertDetailView.setPadding(0, scaledDp(2f, cardGapScale, 0), 0, 0);
        }

        // Exact pixel width fitting for all body & Pink Notify labels so nothing wraps or clips
        int effectiveOverlayPx = Math.max(dp(MIN_OVERLAY_WIDTH_DP), Math.round(wDp * density));
        int bodyInnerPx = Math.max(dp(110), effectiveOverlayPx - rightHandleW - bodyPadL - bodyPadR);
        int cardInnerPx = Math.max(dp(96), bodyInnerPx - (predPadH * 2));
        int colInnerPx = Math.max(dp(44), (cardInnerPx - dp(6)) / 2);
        int pinkInnerPx = Math.max(dp(88), cardInnerPx - (pinkPadH * 2));

        setFittedTextSizeDp(lastOddTextView, 11.0f * fontScale, 6.5f, cardInnerPx);
        float lblDesiredDp = clampFloat(9.8f * fontScale, 6.2f, 14.5f);
        setFittedTextSizeDp(colorLbl, lblDesiredDp, 5.8f, colInnerPx);
        setFittedTextSizeDp(oddLbl, lblDesiredDp, 5.8f, colInnerPx);
        setFittedTextSizeDp(colorTextView, 17.5f * fontScale, 9.2f, colInnerPx);
        setFittedTextSizeDp(pointTextView, 17.5f * fontScale, 9.2f, colInnerPx);

        setFittedTextSizeDp(rangeLabel, lblDesiredDp, 5.8f, Math.max(dp(28), cardInnerPx / 3));
        float rangeLabelW = rangeLabel != null ? measureTextPx(rangeLabel, lblDesiredDp) : dp(28);
        int rangeValMaxPx = Math.max(dp(56), cardInnerPx - Math.round(rangeLabelW) - dp(6));
        setFittedTextSizeDp(rangeTextView, 14.5f * fontScale, 7.2f, rangeValMaxPx);

        setFittedTextSizeDp(pinkAlertTitleView, 10.6f * fontScale, 5.8f, pinkInnerPx);
        setFittedTextSizeDp(pinkAlertDetailView, 9.6f * fontScale, 5.4f, pinkInnerPx);
    }

    private void resetOverlaySizeToDefault() {
        expandedWidthDp = DEFAULT_OVERLAY_WIDTH_DP;
        expandedHeightDp = 0;
        saveOverlaySize();
        if (layoutParams == null || rootContainer == null || windowManager == null) return;
        if (!isCollapsed) {
            layoutParams.width = dp(DEFAULT_OVERLAY_WIDTH_DP);
            layoutParams.height = WindowManager.LayoutParams.WRAP_CONTENT;
            if (middleRow != null && middleRow.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                LinearLayout.LayoutParams mlp = (LinearLayout.LayoutParams) middleRow.getLayoutParams();
                mlp.height = LinearLayout.LayoutParams.WRAP_CONTENT;
                mlp.weight = 0f;
                middleRow.setLayoutParams(mlp);
            }
            applyResponsiveOverlaySizing(layoutParams.width, 0);
            try {
                windowManager.updateViewLayout(rootContainer, layoutParams);
                syncOverlayBounds();
            } catch (Exception ignored) {
            }
        }
    }

    private View.OnTouchListener createResizeTouchListener(final boolean resizeHorizontal, final boolean resizeVertical) {
        return new View.OnTouchListener() {
            private int startWidthPx;
            private int startHeightPx;
            private float startRawX;
            private float startRawY;
            private int maxWidthPx;
            private int maxHeightPx;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (isCollapsed || layoutParams == null || rootContainer == null || windowManager == null) {
                    return false;
                }
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        hideKeyboardAndReleaseFocus();
                        DisplayMetrics dm = getResources().getDisplayMetrics();
                        maxWidthPx = Math.max(dp(DEFAULT_OVERLAY_WIDTH_DP), dm.widthPixels - dp(12));
                        maxHeightPx = Math.max(dp(240), dm.heightPixels - dp(56));
                        startWidthPx = rootContainer.getWidth() > 0 ? rootContainer.getWidth() : layoutParams.width;
                        startHeightPx = rootContainer.getHeight() > 0 ? rootContainer.getHeight() : dp(235);
                        startRawX = event.getRawX();
                        startRawY = event.getRawY();
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE: {
                        float dx = event.getRawX() - startRawX;
                        float dy = event.getRawY() - startRawY;
                        if (Math.abs(dx) > 4f || Math.abs(dy) > 4f) {
                            moved = true;
                        }
                        if (resizeHorizontal) {
                            int nextW = Math.max(dp(MIN_OVERLAY_WIDTH_DP), Math.min(maxWidthPx, startWidthPx + Math.round(dx)));
                            layoutParams.width = nextW;
                            float density = getResources().getDisplayMetrics().density;
                            expandedWidthDp = Math.round(nextW / (density > 0f ? density : 1f));
                        }
                        if (resizeVertical) {
                            int nextH = Math.max(dp(MIN_OVERLAY_HEIGHT_DP), Math.min(maxHeightPx, startHeightPx + Math.round(dy)));
                            layoutParams.height = nextH;
                            if (middleRow != null && middleRow.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                                LinearLayout.LayoutParams mlp = (LinearLayout.LayoutParams) middleRow.getLayoutParams();
                                if (mlp.height != 0 || mlp.weight != 1f) {
                                    mlp.height = 0;
                                    mlp.weight = 1f;
                                    middleRow.setLayoutParams(mlp);
                                }
                            }
                            float density = getResources().getDisplayMetrics().density;
                            expandedHeightDp = Math.round(nextH / (density > 0f ? density : 1f));
                        }
                        int effW = layoutParams.width > 0 ? layoutParams.width : startWidthPx;
                        int effH = layoutParams.height > 0 ? layoutParams.height : 0;
                        applyResponsiveOverlaySizing(effW, effH);
                        try {
                            windowManager.updateViewLayout(rootContainer, layoutParams);
                            syncOverlayBounds();
                        } catch (Exception ignored) {
                        }
                        return true;
                    }
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        if (!moved && event.getAction() == MotionEvent.ACTION_UP) {
                            long nowTap = SystemClock.uptimeMillis();
                            if (nowTap - lastResizeTapMs <= 340L) {
                                lastResizeTapMs = 0L;
                                resetOverlaySizeToDefault();
                                return true;
                            }
                            lastResizeTapMs = nowTap;
                        } else if (moved) {
                            saveOverlaySize();
                        }
                        return true;
                }
                return false;
            }
        };
    }

    private View makeResizeCornerGripView() {
        return new View(this) {
            private final Paint gripPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            {
                gripPaint.setColor(Color.parseColor("#64748B"));
                gripPaint.setStrokeWidth(Math.max(
                    2f,
                    TypedValue.applyDimension(
                        TypedValue.COMPLEX_UNIT_DIP,
                        1.5f,
                        getResources().getDisplayMetrics()
                    )
                ));
                gripPaint.setStrokeCap(Paint.Cap.ROUND);
            }

            @Override
            protected void onDraw(Canvas canvas) {
                super.onDraw(canvas);
                int w = getWidth();
                int h = getHeight();
                if (w <= 0 || h <= 0) return;
                float padR = dp(6);
                float padB = dp(4);
                canvas.drawLine(w - padR - dp(8), h - padB, w - padR, h - padB - dp(8), gripPaint);
                canvas.drawLine(w - padR - dp(4), h - padB, w - padR, h - padB - dp(4), gripPaint);
            }
        };
    }

    private void createOverlayView() {
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) return;
        loadSavedOverlaySize();

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            dp(expandedWidthDp),
            expandedHeightDp > 0 ? dp(expandedHeightDp) : WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = dp(16);
        layoutParams.y = dp(240);

        rootContainer = new LinearLayout(this);
        rootContainer.setOrientation(LinearLayout.VERTICAL);
        rootContainer.setBackground(roundedBg("#E60F172A", "#334155", 14));
        rootContainer.setElevation(dp(10));
        rootContainer.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> syncOverlayBounds());

        // Release keyboard focus when user taps outside the overlay
        rootContainer.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_OUTSIDE && isFocusable) {
                hideKeyboardAndReleaseFocus();
            }
            return false;
        });

        // Header Bar (Aviator + Live Clock + Auto Toggle + App + Collapse + Close)
        headerBar = new LinearLayout(this);
        headerBar.setOrientation(LinearLayout.HORIZONTAL);
        headerBar.setGravity(Gravity.CENTER_VERTICAL);
        headerBar.setPadding(dp(9), dp(7), dp(6), dp(7));
        headerBar.setBackground(roundedBg("#131C2E", "#1E293B", 12));

        LinearLayout titleClockGroup = new LinearLayout(this);
        titleClockGroup.setOrientation(LinearLayout.HORIZONTAL);
        titleClockGroup.setGravity(Gravity.CENTER_VERTICAL);

        headerTitle = new TextView(this);
        headerTitle.setText("Aviator");
        headerTitle.setTextColor(Color.parseColor("#F8FAFC"));
        headerTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        headerTitle.setTypeface(Typeface.DEFAULT_BOLD);
        headerTitle.setSingleLine(true);
        headerTitle.setIncludeFontPadding(false);
        titleClockGroup.addView(headerTitle, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        headerClockView = new TextView(this);
        headerClockView.setTextColor(Color.parseColor("#93C5FD"));
        headerClockView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        headerClockView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        headerClockView.setSingleLine(true);
        headerClockView.setIncludeFontPadding(false);
        headerClockView.setPadding(dp(5), dp(2), dp(5), dp(2));
        headerClockView.setBackground(roundedBg("#0F172A", "#334155", 6));
        LinearLayout.LayoutParams clockLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        clockLp.setMargins(dp(5), 0, dp(4), 0);
        titleClockGroup.addView(headerClockView, clockLp);
        updateHeaderClockUi();

        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        );
        headerBar.addView(titleClockGroup, titleLp);

        // Live Auto-Record toggle right on the floating overlay header
        autoBtn = new TextView(this);
        autoBtn.setText(autoRecordActive ? "Auto ●" : "Auto");
        autoBtn.setTextColor(Color.parseColor(autoRecordActive ? "#34D399" : "#E2E8F0"));
        autoBtn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        autoBtn.setTypeface(Typeface.DEFAULT_BOLD);
        autoBtn.setSingleLine(true);
        autoBtn.setIncludeFontPadding(false);
        autoBtn.setPadding(dp(6), dp(3), dp(6), dp(3));
        autoBtn.setBackground(roundedBg(
            autoRecordActive ? "#064E3B" : "#0F172A",
            autoRecordActive ? "#10B981" : "#334155",
            6
        ));
        LinearLayout.LayoutParams autoLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        autoLp.setMargins(0, 0, dp(3), 0);
        autoBtn.setOnClickListener(v -> {
            hideKeyboardAndReleaseFocus();
            if (autoRecordActive) {
                stopAutoRecordCapture(true);
            } else {
                Intent permIntent = new Intent(this, ScreenCapturePermissionActivity.class);
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(permIntent);
            }
        });
        headerBar.addView(autoBtn, autoLp);

        openBtn = makeHeaderIconButton("App", "#38BDF8");
        openBtn.setOnClickListener(v -> {
            hideKeyboardAndReleaseFocus();
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(openIntent);
        });
        headerBar.addView(openBtn);

        toggleBtn = makeHeaderIconButton("–", "#94A3B8");
        toggleBtn.setOnClickListener(v -> {
            isCollapsed = !isCollapsed;
            middleRow.setVisibility(isCollapsed ? View.GONE : View.VISIBLE);
            bottomResizeRow.setVisibility(isCollapsed ? View.GONE : View.VISIBLE);
            toggleBtn.setText(isCollapsed ? "+" : "–");
            if (isCollapsed) {
                layoutParams.width = dp(Math.max(228, Math.min(expandedWidthDp, 280)));
                layoutParams.height = WindowManager.LayoutParams.WRAP_CONTENT;
                hideKeyboardAndReleaseFocus();
            } else {
                layoutParams.width = dp(expandedWidthDp);
                layoutParams.height = expandedHeightDp > 0
                    ? dp(expandedHeightDp)
                    : WindowManager.LayoutParams.WRAP_CONTENT;
                if (middleRow != null && middleRow.getLayoutParams() instanceof LinearLayout.LayoutParams) {
                    LinearLayout.LayoutParams mlp = (LinearLayout.LayoutParams) middleRow.getLayoutParams();
                    if (expandedHeightDp > 0) {
                        mlp.height = 0;
                        mlp.weight = 1f;
                    } else {
                        mlp.height = LinearLayout.LayoutParams.WRAP_CONTENT;
                        mlp.weight = 0f;
                    }
                    middleRow.setLayoutParams(mlp);
                }
                applyResponsiveOverlaySizing(layoutParams.width, layoutParams.height > 0 ? layoutParams.height : 0);
                refreshPinkTimeAlertUi();
            }
            try {
                windowManager.updateViewLayout(rootContainer, layoutParams);
                syncOverlayBounds();
            } catch (Exception ignored) {
            }
        });
        headerBar.addView(toggleBtn);

        closeBtn = makeHeaderIconButton("✕", "#F87171");
        closeBtn.setOnClickListener(v -> stopSelf());
        headerBar.addView(closeBtn);

        // Make header draggable across the entire screen
        headerBar.setOnTouchListener(new View.OnTouchListener() {
            private int initialX;
            private int initialY;
            private float initialTouchX;
            private float initialTouchY;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = layoutParams.x;
                        initialY = layoutParams.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        layoutParams.x = initialX + Math.round(event.getRawX() - initialTouchX);
                        layoutParams.y = initialY + Math.round(event.getRawY() - initialTouchY);
                        try {
                            windowManager.updateViewLayout(rootContainer, layoutParams);
                            syncOverlayBounds();
                        } catch (Exception ignored) {
                        }
                        return true;
                }
                return false;
            }
        });

        rootContainer.addView(headerBar);

        // Middle Row: Scrollable Body + Right-Edge Horizontal Resize Strip
        middleRow = new LinearLayout(this);
        middleRow.setOrientation(LinearLayout.HORIZONTAL);

        bodyScrollView = new ScrollView(this);
        bodyScrollView.setVerticalScrollBarEnabled(false);
        bodyScrollView.setFillViewport(true);

        // Expandable Body (Matches APK: Add Odd -> After Odd -> Color, Odd & Range)
        bodyContainer = new LinearLayout(this);
        bodyContainer.setOrientation(LinearLayout.VERTICAL);
        bodyContainer.setPadding(dp(10), dp(9), dp(4), dp(6));

        // 1. Add Odd Input Row
        inputRow = new LinearLayout(this);
        inputRow.setOrientation(LinearLayout.HORIZONTAL);
        inputRow.setGravity(Gravity.CENTER_VERTICAL);

        oddInput = new EditText(this);
        oddInput.setHint("Type odd (1.74)");
        oddInput.setHintTextColor(Color.parseColor("#64748B"));
        oddInput.setTextColor(Color.parseColor("#F8FAFC"));
        oddInput.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 12);
        oddInput.setTypeface(Typeface.MONOSPACE);
        oddInput.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        oddInput.setSingleLine(true);
        oddInput.setIncludeFontPadding(false);
        oddInput.setGravity(Gravity.CENTER_VERTICAL);
        oddInput.setPadding(dp(9), 0, dp(9), 0);
        oddInput.setBackground(roundedBg("#0F172A", "#334155", 8));
        oddInput.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_UP) {
                setOverlayFocusable(true);
                oddInput.requestFocus();
                mainHandler.postDelayed(() -> {
                    InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (imm != null) {
                        imm.showSoftInput(oddInput, InputMethodManager.SHOW_IMPLICIT);
                    }
                }, 60);
            }
            return false;
        });

        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(
            0, dp(34), 1f
        );
        inputLp.setMargins(0, 0, dp(6), 0);
        inputRow.addView(oddInput, inputLp);

        addBtn = new Button(this);
        addBtn.setText("Add");
        addBtn.setAllCaps(false);
        addBtn.setTextColor(Color.parseColor("#022C22"));
        addBtn.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11);
        addBtn.setTypeface(Typeface.DEFAULT_BOLD);
        addBtn.setSingleLine(true);
        addBtn.setIncludeFontPadding(false);
        addBtn.setPadding(dp(6), 0, dp(6), 0);
        addBtn.setMinWidth(0);
        addBtn.setMinimumWidth(0);
        addBtn.setMinHeight(0);
        addBtn.setMinimumHeight(0);
        addBtn.setBackground(roundedBg("#34D399", "#10B981", 8));
        addBtn.setOnClickListener(v -> {
            String raw = oddInput.getText().toString().trim().replace("x", "").replace("X", "");
            try {
                double val = Double.parseDouble(raw);
                if (val >= 1.0 && val <= 1000000.0) {
                    oddInput.setText("");
                    recordNativeOddAndEmit(val, currentTrueUtcMs());
                    computeAndRenderNativePrediction();
                    hideKeyboardAndReleaseFocus();
                }
            } catch (NumberFormatException ignored) {
            }
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
            dp(54), dp(34)
        );
        inputRow.addView(addBtn, btnLp);
        bodyContainer.addView(inputRow);

        // 2. Prediction Card (After Odd -> Color & Odd -> Range)
        predCard = new LinearLayout(this);
        predCard.setOrientation(LinearLayout.VERTICAL);
        predCard.setBackground(roundedBg("#0B1120", "#1E293B", 10));
        predCard.setPadding(dp(10), dp(8), dp(10), dp(9));
        LinearLayout.LayoutParams predCardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        predCardLp.setMargins(0, dp(8), 0, 0);

        // After this odd
        lastOddTextView = new TextView(this);
        lastOddTextView.setText("After --");
        lastOddTextView.setTextColor(Color.parseColor("#94A3B8"));
        lastOddTextView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11);
        lastOddTextView.setTypeface(Typeface.MONOSPACE);
        lastOddTextView.setSingleLine(true);
        lastOddTextView.setIncludeFontPadding(false);
        lastOddTextView.setPadding(0, 0, 0, dp(6));
        predCard.addView(lastOddTextView);

        topDivider = new View(this);
        topDivider.setBackgroundColor(Color.parseColor("#1E293B"));
        predCard.addView(topDivider, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        ));

        // Color + Odd Row
        colorOddRow = new LinearLayout(this);
        colorOddRow.setOrientation(LinearLayout.HORIZONTAL);
        colorOddRow.setGravity(Gravity.BOTTOM);
        colorOddRow.setPadding(0, dp(7), 0, dp(7));

        LinearLayout colorCol = new LinearLayout(this);
        colorCol.setOrientation(LinearLayout.VERTICAL);
        colorLbl = new TextView(this);
        colorLbl.setText("Color");
        colorLbl.setTextColor(Color.parseColor("#94A3B8"));
        colorLbl.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        colorLbl.setSingleLine(true);
        colorLbl.setIncludeFontPadding(false);
        colorCol.addView(colorLbl);

        colorTextView = new TextView(this);
        colorTextView.setText("Blue");
        colorTextView.setTextColor(Color.parseColor("#38BDF8"));
        colorTextView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 18);
        colorTextView.setTypeface(Typeface.DEFAULT_BOLD);
        colorTextView.setSingleLine(true);
        colorTextView.setIncludeFontPadding(false);
        colorCol.addView(colorTextView);
        colorOddRow.addView(colorCol, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        LinearLayout oddCol = new LinearLayout(this);
        oddCol.setOrientation(LinearLayout.VERTICAL);
        oddCol.setGravity(Gravity.END);
        oddLbl = new TextView(this);
        oddLbl.setText("Odd");
        oddLbl.setTextColor(Color.parseColor("#94A3B8"));
        oddLbl.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        oddLbl.setSingleLine(true);
        oddLbl.setIncludeFontPadding(false);
        oddLbl.setGravity(Gravity.END);
        oddCol.addView(oddLbl);

        pointTextView = new TextView(this);
        pointTextView.setText("--");
        pointTextView.setTextColor(Color.parseColor("#FFFFFF"));
        pointTextView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 18);
        pointTextView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        pointTextView.setSingleLine(true);
        pointTextView.setIncludeFontPadding(false);
        pointTextView.setGravity(Gravity.END);
        oddCol.addView(pointTextView);
        colorOddRow.addView(oddCol, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        predCard.addView(colorOddRow);

        midDivider = new View(this);
        midDivider.setBackgroundColor(Color.parseColor("#1E293B"));
        predCard.addView(midDivider, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        ));

        // Range Row
        rangeRow = new LinearLayout(this);
        rangeRow.setOrientation(LinearLayout.HORIZONTAL);
        rangeRow.setGravity(Gravity.CENTER_VERTICAL);
        rangeRow.setPadding(0, dp(7), 0, 0);

        rangeLabel = new TextView(this);
        rangeLabel.setText("Range");
        rangeLabel.setTextColor(Color.parseColor("#94A3B8"));
        rangeLabel.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        rangeLabel.setSingleLine(true);
        rangeLabel.setIncludeFontPadding(false);
        rangeRow.addView(rangeLabel, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        rangeTextView = new TextView(this);
        rangeTextView.setText("--");
        rangeTextView.setTextColor(Color.parseColor("#2DD4BF"));
        rangeTextView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15);
        rangeTextView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        rangeTextView.setSingleLine(true);
        rangeTextView.setIncludeFontPadding(false);
        rangeTextView.setGravity(Gravity.END);
        rangeRow.addView(rangeTextView, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        predCard.addView(rangeRow);

        // Pink Time Alert Banner (shown below Range only when a tracked Pink's 5–60m cycle is near or reached)
        pinkAlertDivider = new View(this);
        pinkAlertDivider.setBackgroundColor(Color.parseColor("#831843"));
        LinearLayout.LayoutParams pinkDivLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        );
        pinkDivLp.setMargins(0, dp(7), 0, 0);
        pinkAlertDivider.setVisibility(View.GONE);
        predCard.addView(pinkAlertDivider, pinkDivLp);

        pinkAlertContainer = new LinearLayout(this);
        pinkAlertContainer.setOrientation(LinearLayout.VERTICAL);
        pinkAlertContainer.setPadding(dp(8), dp(6), dp(8), dp(6));
        pinkAlertContainer.setBackground(roundedBg("#3B0764", "#EC4899", 8));
        LinearLayout.LayoutParams pinkBoxLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        pinkBoxLp.setMargins(0, dp(6), 0, 0);
        pinkAlertContainer.setVisibility(View.GONE);

        pinkAlertTitleView = new TextView(this);
        pinkAlertTitleView.setText("");
        pinkAlertTitleView.setTextColor(Color.parseColor("#F9A8D4"));
        pinkAlertTitleView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11);
        pinkAlertTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        pinkAlertTitleView.setSingleLine(true);
        pinkAlertTitleView.setIncludeFontPadding(false);
        pinkAlertContainer.addView(pinkAlertTitleView);

        pinkAlertDetailView = new TextView(this);
        pinkAlertDetailView.setText("");
        pinkAlertDetailView.setTextColor(Color.parseColor("#FCE7F3"));
        pinkAlertDetailView.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 10);
        pinkAlertDetailView.setTypeface(Typeface.MONOSPACE);
        pinkAlertDetailView.setSingleLine(true);
        pinkAlertDetailView.setIncludeFontPadding(false);
        pinkAlertDetailView.setPadding(0, dp(2), 0, 0);
        pinkAlertContainer.addView(pinkAlertDetailView);

        predCard.addView(pinkAlertContainer, pinkBoxLp);

        bodyContainer.addView(predCard, predCardLp);
        bodyScrollView.addView(bodyContainer, new ScrollView.LayoutParams(
            ScrollView.LayoutParams.MATCH_PARENT,
            ScrollView.LayoutParams.WRAP_CONTENT
        ));
        middleRow.addView(bodyScrollView, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.MATCH_PARENT, 1f
        ));

        // Right-edge Horizontal Resize Handle (stretch or compress width)
        rightEdgeHandle = new LinearLayout(this);
        rightEdgeHandle.setOrientation(LinearLayout.VERTICAL);
        rightEdgeHandle.setGravity(Gravity.CENTER);
        View rightPill = new View(this);
        GradientDrawable rightPillBg = new GradientDrawable();
        rightPillBg.setColor(Color.parseColor("#475569"));
        rightPillBg.setCornerRadius(dp(2));
        rightPill.setBackground(rightPillBg);
        rightEdgeHandle.addView(rightPill, new LinearLayout.LayoutParams(dp(3), dp(24)));
        rightEdgeHandle.setOnTouchListener(createResizeTouchListener(true, false));
        middleRow.addView(rightEdgeHandle, new LinearLayout.LayoutParams(
            dp(11), LinearLayout.LayoutParams.MATCH_PARENT
        ));

        LinearLayout.LayoutParams middleLp = expandedHeightDp > 0
            ? new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
            : new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        rootContainer.addView(middleRow, middleLp);

        // Bottom Resize Bar: Vertical Edge Handle + Bottom-Right Diagonal Corner Handle
        bottomResizeRow = new LinearLayout(this);
        bottomResizeRow.setOrientation(LinearLayout.HORIZONTAL);
        bottomResizeRow.setGravity(Gravity.CENTER_VERTICAL);

        bottomVerticalHandle = new LinearLayout(this);
        bottomVerticalHandle.setOrientation(LinearLayout.HORIZONTAL);
        bottomVerticalHandle.setGravity(Gravity.CENTER);
        bottomVerticalHandle.setPadding(dp(24), 0, 0, 0);
        View bottomPill = new View(this);
        GradientDrawable bottomPillBg = new GradientDrawable();
        bottomPillBg.setColor(Color.parseColor("#475569"));
        bottomPillBg.setCornerRadius(dp(2));
        bottomPill.setBackground(bottomPillBg);
        bottomVerticalHandle.addView(bottomPill, new LinearLayout.LayoutParams(dp(30), dp(3)));
        bottomVerticalHandle.setOnTouchListener(createResizeTouchListener(false, true));
        bottomResizeRow.addView(bottomVerticalHandle, new LinearLayout.LayoutParams(
            0, dp(16), 1f
        ));

        cornerGrip = makeResizeCornerGripView();
        cornerGrip.setOnTouchListener(createResizeTouchListener(true, true));
        bottomResizeRow.addView(cornerGrip, new LinearLayout.LayoutParams(dp(26), dp(16)));

        rootContainer.addView(bottomResizeRow, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(16)
        ));

        applyResponsiveOverlaySizing(
            dp(expandedWidthDp),
            expandedHeightDp > 0 ? dp(expandedHeightDp) : 0
        );

        windowManager.addView(rootContainer, layoutParams);
        syncOverlayBounds();
        refreshPinkTimeAlertUi();
    }

    private long currentTrueUtcMs() {
        long baseUtc = syncedUtcBaseMs;
        long baseElapsed = syncedElapsedBaseMs;
        if (baseUtc > 0L && baseElapsed > 0L) {
            return baseUtc + Math.max(0L, SystemClock.elapsedRealtime() - baseElapsed);
        }
        return System.currentTimeMillis();
    }

    private void syncTrueUniversalTimeAsync() {
        new Thread(() -> {
            String[] endpoints = new String[] {
                "https://www.google.com/generate_204",
                "https://cloudflare.com/cdn-cgi/trace"
            };
            for (String endpoint : endpoints) {
                HttpURLConnection conn = null;
                try {
                    long t0 = SystemClock.elapsedRealtime();
                    URL url = new URL(endpoint);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("HEAD");
                    conn.setConnectTimeout(2500);
                    conn.setReadTimeout(2500);
                    conn.setUseCaches(false);
                    conn.connect();
                    long t1 = SystemClock.elapsedRealtime();
                    long serverDateMs = conn.getDate();
                    if (serverDateMs > 1_700_000_000_000L) {
                        long tMid = t0 + ((t1 - t0) / 2L);
                        long serverMidMs = serverDateMs + 500L;
                        long deviceNowMs = System.currentTimeMillis();
                        if (Math.abs(serverMidMs - deviceNowMs) <= 1500L) {
                            syncedUtcBaseMs = deviceNowMs;
                        } else {
                            syncedUtcBaseMs = serverMidMs;
                        }
                        syncedElapsedBaseMs = tMid;
                        updateHeaderClockUi();
                        return;
                    }
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) {
                        conn.disconnect();
                    }
                }
            }
        }, "UtcTimeSync").start();
    }

    private void updateHeaderClockUi() {
        if (headerClockView == null) return;
        SimpleDateFormat clockFmt = new SimpleDateFormat("HH:mm:ss", Locale.US);
        clockFmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        String formatted = clockFmt.format(new Date(currentTrueUtcMs()));
        if (Looper.myLooper() == Looper.getMainLooper()) {
            headerClockView.setText(formatted);
        } else {
            mainHandler.post(() -> {
                if (headerClockView != null) {
                    headerClockView.setText(formatted);
                }
            });
        }
    }

    private TextView makeHeaderIconButton(String label, String colorHex) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor(colorHex));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 11);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setSingleLine(true);
        tv.setIncludeFontPadding(false);
        tv.setPadding(dp(5), dp(3), dp(5), dp(3));
        return tv;
    }

    private void hideKeyboardAndReleaseFocus() {
        if (oddInput != null) {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(oddInput.getWindowToken(), 0);
            }
            oddInput.clearFocus();
        }
        setOverlayFocusable(false);
    }

    private int getColorHexForLabel(String label, boolean isRange) {
        if ("Pink".equalsIgnoreCase(label)) {
            return Color.parseColor(isRange ? "#F9A8D4" : "#F472B6");
        }
        if ("Purple".equalsIgnoreCase(label)) {
            return Color.parseColor(isRange ? "#D8B4FE" : "#C084FC");
        }
        return Color.parseColor(isRange ? "#2DD4BF" : "#38BDF8");
    }

    private void updateOverlayUi(Intent intent) {
        String pointText = intent.getStringExtra("pointText");
        String colorLabel = intent.getStringExtra("colorLabel");
        String rangeText = intent.getStringExtra("rangeText");
        String lastOddText = intent.getStringExtra("lastOddText");
        int roundCount = intent.getIntExtra("roundCount", -1);
        String recentHistoryCsv = intent.getStringExtra("recentHistoryCsv");
        String recentTimestampsCsv = intent.getStringExtra("recentTimestampsCsv");
        String trackedPinksCsv = intent.getStringExtra("trackedPinksCsv");

        boolean shouldApplyUi = true;
        synchronized (HISTORY_LOCK) {
            if (roundCount == 0) {
                // Explicit reset/refresh from main app
                nativeHistory.clear();
                nativeTimestamps.clear();
                trackedPinks.clear();
                pendingOddsQueue.clear();
                pendingSyncedBarNewestFirst = null;
                lastNativeMutationMs = 0L;
                saveVaultToDiskLocked();
            } else {
                if (trackedPinksCsv != null && !trackedPinksCsv.isEmpty()) {
                    parseTrackedPinksCsvLocked(trackedPinksCsv);
                }
                if (recentHistoryCsv != null && !recentHistoryCsv.isEmpty()) {
                    String[] parts = recentHistoryCsv.split(",");
                    List<Double> parsedVals = new ArrayList<>(parts.length);
                    for (String p : parts) {
                        try {
                            double v = Double.parseDouble(p.trim());
                            if (Double.isFinite(v) && v >= 1.0 && v <= 1000000.0) {
                                parsedVals.add(v);
                            }
                        } catch (NumberFormatException ignored) {
                        }
                    }
                    boolean jsCaughtUp = pendingOddsQueue.isEmpty()
                        || nativeHistory.isEmpty()
                        || (!parsedVals.isEmpty()
                            && approxEqual(parsedVals.get(parsedVals.size() - 1), nativeHistory.get(nativeHistory.size() - 1)));
                    if (!parsedVals.isEmpty() && (nativeHistory.isEmpty() || jsCaughtUp)) {
                        List<Long> parsedTs = new ArrayList<>(parsedVals.size());
                        if (recentTimestampsCsv != null && !recentTimestampsCsv.isEmpty()) {
                            String[] tParts = recentTimestampsCsv.split(",");
                            for (String tp : tParts) {
                                try {
                                    parsedTs.add(Long.parseLong(tp.trim()));
                                } catch (NumberFormatException ignored) {
                                }
                            }
                        }
                        nativeHistory.clear();
                        nativeTimestamps.clear();
                        if (parsedTs.size() == parsedVals.size()) {
                            for (int i = 0; i < parsedVals.size(); i++) {
                                double v = parsedVals.get(i);
                                long t = parsedTs.get(i);
                                nativeHistory.add(v);
                                nativeTimestamps.add(t);
                                if (v >= 2.0 && v < 10.0) {
                                    recordTrackedPurpleLocked(v, t, true);
                                }
                            }
                        } else {
                            long now = currentTrueUtcMs();
                            long[] est = new long[parsedVals.size()];
                            long cursor = now;
                            for (int i = parsedVals.size() - 1; i >= 0; i--) {
                                est[i] = cursor;
                                cursor -= estimateRoundDurationMs(parsedVals.get(i));
                            }
                            for (int i = 0; i < parsedVals.size(); i++) {
                                double v = parsedVals.get(i);
                                nativeHistory.add(v);
                                nativeTimestamps.add(est[i]);
                                if (v >= 2.0 && v < 10.0) {
                                    recordTrackedPurpleLocked(v, est[i], false);
                                }
                            }
                        }
                    }
                    // Never let a delayed stale background WebView render overwrite a newer native Auto-Record prediction
                    if (!nativeHistory.isEmpty()
                        && !jsCaughtUp
                        && (autoRecordActive || (System.currentTimeMillis() - lastNativeMutationMs) < 15000L)) {
                        shouldApplyUi = false;
                    }
                }
                saveVaultToDiskLocked();
            }
        }

        if (shouldApplyUi) {
            renderPredictionToViews(lastOddText, colorLabel, pointText, rangeText);
        } else {
            refreshPinkTimeAlertUi();
        }
    }
}
`;

// 4. InAppUpdaterPlugin.java: Downloads & launches APK update directly inside the app (no GitHub browser redirect)
const inAppUpdaterPluginJava = `package com.aviatorpredict.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "InAppUpdater")
public class InAppUpdaterPlugin extends Plugin {

    private static final AtomicBoolean downloadInProgress = new AtomicBoolean(false);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private boolean canInstallPackages() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        return ctx.getPackageManager().canRequestPackageInstalls();
    }

    private boolean isTrustedHttpsUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            URL u = new URL(rawUrl.trim());
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost();
            if (host == null) return false;
            String h = host.toLowerCase(Locale.US);
            return h.equals("github.com")
                || h.endsWith(".github.com")
                || h.endsWith(".githubusercontent.com");
        } catch (Exception e) {
            return false;
        }
    }

    private void emitProgress(String stage, int percent, long downloaded, long total, String message) {
        mainHandler.post(() -> {
            JSObject data = new JSObject();
            data.put("stage", stage);
            data.put("percent", percent);
            data.put("bytesDownloaded", downloaded);
            data.put("totalBytes", total);
            data.put("message", message);
            notifyListeners("updateProgress", data, false);
        });
    }

    @PluginMethod
    public void checkInstallPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", canInstallPackages());
        ret.put("supported", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestInstallPermission(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackages()) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            ret.put("opened", true);
        } else {
            ret.put("opened", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String downloadUrl = call.getString("url", "");
        String version = call.getString("version", "latest");

        if (!isTrustedHttpsUrl(downloadUrl)) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", "Untrusted update download URL.");
            call.resolve(ret);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !canInstallPackages()) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needsInstallPermission", true);
            call.resolve(ret);
            return;
        }

        if (!downloadInProgress.compareAndSet(false, true)) {
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
            return;
        }

        JSObject immediate = new JSObject();
        immediate.put("started", true);
        call.resolve(immediate);

        final Context appCtx = getContext().getApplicationContext();

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                emitProgress("downloading", 0, 0, -1, "Connecting to release package...");

                String currentUrlStr = downloadUrl;
                int redirects = 0;
                while (redirects < 6) {
                    if (!isTrustedHttpsUrl(currentUrlStr)) {
                        throw new SecurityException("Blocked redirect to untrusted host.");
                    }
                    URL url = new URL(currentUrlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "AviatorPredict-Android-Updater");
                    conn.connect();

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.trim().isEmpty()) {
                            throw new Exception("Update redirect missing location.");
                        }
                        URL nextUrl = new URL(url, location);
                        currentUrlStr = nextUrl.toString();
                        redirects++;
                        continue;
                    }

                    if (code < 200 || code >= 300) {
                        throw new Exception("Download failed (HTTP " + code + ").");
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("Too many redirects while downloading update.");
                }

                long totalBytes = conn.getContentLengthLong();
                File updatesDir = new File(appCtx.getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new Exception("Could not create update cache folder.");
                }
                File partFile = new File(updatesDir, "Aviator-Predict-update.apk.part");
                File finalApk = new File(updatesDir, "Aviator-Predict-update.apk");
                if (partFile.exists()) partFile.delete();

                long downloaded = 0;
                long lastEmitMs = 0;
                byte[] buffer = new byte[16384];

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(partFile)
                ) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;
                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 120) {
                            lastEmitMs = now;
                            int pct = totalBytes > 0
                                ? (int) Math.min(99, Math.round((downloaded * 100.0) / totalBytes))
                                : 50;
                            emitProgress(
                                "downloading",
                                pct,
                                downloaded,
                                totalBytes,
                                "Downloading v" + version + " (" + pct + "%)..."
                            );
                        }
                    }
                    out.flush();
                }

                if (downloaded < 100_000L) {
                    partFile.delete();
                    throw new Exception("Downloaded update file is incomplete or invalid.");
                }

                if (finalApk.exists()) finalApk.delete();
                if (!partFile.renameTo(finalApk)) {
                    throw new Exception("Could not prepare APK file for installation.");
                }

                emitProgress(
                    "installing",
                    100,
                    downloaded,
                    totalBytes > 0 ? totalBytes : downloaded,
                    "Download complete — opening Android installer..."
                );

                Uri apkUri = FileProvider.getUriForFile(
                    appCtx,
                    appCtx.getPackageName() + ".fileprovider",
                    finalApk
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK
                );
                appCtx.startActivity(installIntent);
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : "In-app update download failed.";
                emitProgress("error", 0, 0, -1, msg);
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                }
                downloadInProgress.set(false);
            }
        }).start();
    }
}
`;

// 5. values-v35/styles.xml: Dark status/nav bar + API 35 safe-area enforcement
const stylesV35Xml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">#000000</item>
        <item name="android:windowBackground">#000000</item>
        <item name="android:statusBarColor">#000000</item>
        <item name="android:navigationBarColor">#000000</item>
        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>
    </style>
</resources>
`;

fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), mainActivityJava, 'utf8');
fs.writeFileSync(
  path.join(javaDir, 'FloatingOverlayPlugin.java'),
  floatingOverlayPluginJava,
  'utf8'
);
fs.writeFileSync(
  path.join(javaDir, 'ScreenCapturePermissionActivity.java'),
  screenCapturePermissionActivityJava,
  'utf8'
);
fs.writeFileSync(
  path.join(javaDir, 'FloatingOverlayService.java'),
  floatingOverlayServiceJava,
  'utf8'
);
fs.writeFileSync(
  path.join(javaDir, 'InAppUpdaterPlugin.java'),
  inAppUpdaterPluginJava,
  'utf8'
);
fs.writeFileSync(path.join(stylesV35Dir, 'styles.xml'), stylesV35Xml, 'utf8');

// Ensure FileProvider exposes cache/updates/ for in-app APK installation
const xmlDir = path.join(androidRoot, 'app', 'src', 'main', 'res', 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
const filePathsXmlPath = path.join(xmlDir, 'file_paths.xml');
const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
    <cache-path name="apk_updates" path="updates/" />
</paths>
`;
fs.writeFileSync(filePathsXmlPath, filePathsXml, 'utf8');

// 6. Patch android/app/build.gradle to bundle offline ML Kit Text Recognition for Live Auto-Record
const appBuildGradlePath = path.join(androidRoot, 'app', 'build.gradle');
if (fs.existsSync(appBuildGradlePath)) {
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  if (!gradle.includes('com.google.mlkit:text-recognition')) {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      'dependencies {\n    implementation "com.google.mlkit:text-recognition:16.0.1"'
    );
    fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
  }
}

// 7. Patch AndroidManifest.xml with SYSTEM_ALERT_WINDOW, FOREGROUND_SERVICE_MEDIA_PROJECTION, REQUEST_INSTALL_PACKAGES, service & permission activity
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    '<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />',
    '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  ];

  const missingPerms = permissions.filter((p) => !manifest.includes(p));
  if (missingPerms.length > 0) {
    manifest = manifest.replace(
      '<application',
      `${missingPerms.map((p) => `    ${p}`).join('\n')}\n\n    <application`
    );
  }

  if (!manifest.includes('android:name=".ScreenCapturePermissionActivity"')) {
    const activityBlock = `
        <activity
            android:name=".ScreenCapturePermissionActivity"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:excludeFromRecents="true"
            android:exported="false" />
    </application>`;
    manifest = manifest.replace('</application>', activityBlock);
  }

  if (!manifest.includes('android:name=".FloatingOverlayService"')) {
    const serviceBlock = `
        <service
            android:name=".FloatingOverlayService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="specialUse|mediaProjection">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Draggable floating probability overlay displayed over other apps at user request" />
        </service>
    </application>`;
    manifest = manifest.replace('</application>', serviceBlock);
  } else {
    manifest = manifest.replace(
      'android:foregroundServiceType="specialUse"',
      'android:foregroundServiceType="specialUse|mediaProjection"'
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 8. Install custom Aviator APK launcher icons (all densities + Android 8+ adaptive icon)
const resDir = path.join(androidRoot, 'app', 'src', 'main', 'res');
const iconSourceDir = path.resolve(process.cwd(), 'public', 'icons', 'android');
const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];

if (fs.existsSync(iconSourceDir)) {
  for (const density of densities) {
    const mipmapDir = path.join(resDir, `mipmap-${density}`);
    fs.mkdirSync(mipmapDir, { recursive: true });

    const legacySrc = path.join(iconSourceDir, `ic_launcher_${density}.png`);
    const fgSrc = path.join(iconSourceDir, `ic_launcher_foreground_${density}.png`);

    if (fs.existsSync(legacySrc)) {
      fs.copyFileSync(legacySrc, path.join(mipmapDir, 'ic_launcher.png'));
      fs.copyFileSync(legacySrc, path.join(mipmapDir, 'ic_launcher_round.png'));
    }
    if (fs.existsSync(fgSrc)) {
      fs.copyFileSync(fgSrc, path.join(mipmapDir, 'ic_launcher_foreground.png'));
    }
  }

  // Adaptive icon pure black background matching the Aviator logo canvas
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const icBgXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#000000</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'ic_launcher_background.xml'), icBgXml, 'utf8');

  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');
}

console.log(
  'Patched Android project with Aviator APK launcher icons, Safe-Area WindowInsets, FloatingOverlayPlugin, Live Auto-Record (MediaProjection + ML Kit OCR), InAppUpdaterPlugin, and manifest permissions.'
);
