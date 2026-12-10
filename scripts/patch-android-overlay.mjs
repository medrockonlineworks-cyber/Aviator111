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
        int bgColor = Color.parseColor("#0B0E14");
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

    public static void emitOddAdded(double value) {
        if (activeInstance == null) return;
        JSObject data = new JSObject();
        data.put("value", value);
        activeInstance.notifyListeners("overlayOddAdded", data, true);
    }

    public static void emitHistorySynced(double[] valuesNewestFirst) {
        if (activeInstance == null || valuesNewestFirst == null || valuesNewestFirst.length == 0) return;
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

    public static void emitAutoRecordState(boolean active, String status) {
        if (activeInstance == null) return;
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

    private void attachPayload(Intent intent, PluginCall call) {
        intent.putExtra("pointText", call.getString("pointText", "--"));
        intent.putExtra("colorLabel", call.getString("colorLabel", "Blue"));
        intent.putExtra("rangeText", call.getString("rangeText", "1.00x – 2.85x"));
        intent.putExtra("subBandsText", call.getString("subBandsText", ""));
        intent.putExtra("coverageText", call.getString("coverageText", ""));
        intent.putExtra("lastOddText", call.getString("lastOddText", "After --"));
        intent.putExtra("verdictText", call.getString("verdictText", ""));
        intent.putExtra("roundCount", call.getInt("roundCount", 0));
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
import android.provider.Settings;
import android.text.InputType;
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
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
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
    private static final long SCAN_INTERVAL_MS = 1100L;

    private static final Pattern MULTIPLIER_X_PATTERN =
        Pattern.compile("^([0-9OoIl]{1,4}[.,][0-9OoIl]{1,2})[xX×]$");
    private static final Pattern MULTIPLIER_NUM_PATTERN =
        Pattern.compile("^([0-9OoIl]{1,4}[.,][0-9OoIl]{1,2})$");

    private static volatile boolean running = false;
    private static volatile boolean autoRecordActive = false;

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private LinearLayout rootContainer;
    private LinearLayout bodyContainer;
    private TextView headerTitle;
    private TextView autoBtn;
    private TextView toggleBtn;
    private TextView lastOddTextView;
    private TextView colorTextView;
    private TextView pointTextView;
    private TextView rangeTextView;
    private EditText oddInput;
    private boolean isCollapsed = false;
    private boolean isFocusable = false;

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

    public static boolean isServiceRunning() {
        return running;
    }

    public static boolean isAutoRecordActive() {
        return autoRecordActive;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        startAsForeground(false);
        createOverlayView();
        running = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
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
        overlayLeft = layoutParams.x;
        overlayTop = layoutParams.y;
        overlayRight = layoutParams.x + (w > 0 ? w : dp(254));
        overlayBottom = layoutParams.y + (h > 0 ? h : dp(210));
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
                autoBtn.setTextColor(Color.parseColor("#CBD5E1"));
                autoBtn.setBackground(roundedBg("#1E293B", "#334155", 6));
            }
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

            if (ocrBusy.compareAndSet(false, true)) {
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

                        // Crop top history zone (7% to 52% of screen height — covers browser & APK layouts)
                        int cropTop = Math.max(0, Math.round(captureHeight * 0.07f));
                        int cropH = Math.min(
                            captureHeight - cropTop,
                            Math.max(120, Math.round(captureHeight * 0.45f))
                        );
                        cropped = Bitmap.createBitmap(fullBitmap, 0, cropTop, captureWidth, cropH);
                        fullBitmap.recycle();
                        fullBitmap = null;

                        // Mask out our own Floating Overlay bounds so OCR never reads our own prediction
                        Canvas maskCanvas = new Canvas(cropped);
                        Paint maskPaint = new Paint();
                        maskPaint.setColor(Color.BLACK);
                        maskPaint.setStyle(Paint.Style.FILL);
                        int mLeft = Math.round(overlayLeft * captureScale) - 6;
                        int mTop = Math.round(overlayTop * captureScale) - cropTop - 6;
                        int mRight = Math.round(overlayRight * captureScale) + 6;
                        int mBottom = Math.round(overlayBottom * captureScale) + 6 - cropTop;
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
                                    List<Double> bar = extractHistoryBar(visionText, cropH);
                                    if (bar != null && bar.size() >= 3) {
                                        processScannedBar(bar);
                                    }
                                } finally {
                                    bitmapForOcr.recycle();
                                    ocrBusy.set(false);
                                }
                            })
                            .addOnFailureListener(e -> {
                                bitmapForOcr.recycle();
                                ocrBusy.set(false);
                            });
                    } else {
                        ocrBusy.set(false);
                    }
                } catch (Exception e) {
                    if (image != null) {
                        try { image.close(); } catch (Exception ignored) {}
                    }
                    if (fullBitmap != null && !fullBitmap.isRecycled()) {
                        fullBitmap.recycle();
                    }
                    if (cropped != null && !cropped.isRecycled()) {
                        cropped.recycle();
                    }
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

    private List<Double> extractHistoryBar(Text visionText, int cropHeight) {
        List<ChipToken> tokens = new ArrayList<>();
        int maxChipHeight = Math.max(36, Math.round(cropHeight * 0.14f));

        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                List<Text.Element> elements = line.getElements();
                for (int i = 0; i < elements.size(); i++) {
                    Text.Element el = elements.get(i);
                    Rect box = el.getBoundingBox();
                    if (box == null) continue;
                    int h = box.height();
                    // Ignore giant center flying multiplier (e.g. 1.65x)
                    if (h <= 0 || h > maxChipHeight) continue;

                    String txt = el.getText();
                    Double val = parseOcrMultiplier(txt, true);
                    if (val == null && i + 1 < elements.size()) {
                        String nextTxt = elements.get(i + 1).getText().trim();
                        if ("x".equalsIgnoreCase(nextTxt) || "×".equals(nextTxt)) {
                            val = parseOcrMultiplier(txt, false);
                        }
                    }
                    if (val != null) {
                        tokens.add(new ChipToken(val, box.left, box.centerY(), h));
                    }
                }
            }
        }

        if (tokens.size() < 3) return null;

        // Group x-suffixed chips into horizontal rows by centerY
        List<List<ChipToken>> rows = new ArrayList<>();
        for (ChipToken tok : tokens) {
            boolean placed = false;
            for (List<ChipToken> row : rows) {
                int avgY = 0;
                int avgH = 0;
                for (ChipToken r : row) {
                    avgY += r.centerY;
                    avgH += r.height;
                }
                avgY /= row.size();
                avgH /= row.size();
                int yTol = Math.max(18, Math.round(avgH * 1.15f));
                if (Math.abs(tok.centerY - avgY) <= yTol) {
                    row.add(tok);
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                List<ChipToken> newRow = new ArrayList<>();
                newRow.add(tok);
                rows.add(newRow);
            }
        }

        // Choose the best horizontal row (>= 3 chips, preferring most chips then smaller/top bar)
        List<ChipToken> bestRow = null;
        for (List<ChipToken> row : rows) {
            if (row.size() < 3) continue;
            if (bestRow == null || row.size() > bestRow.size()) {
                bestRow = row;
            }
        }
        if (bestRow == null) return null;

        Collections.sort(bestRow, (a, b) -> Integer.compare(a.left, b.left));
        List<Double> result = new ArrayList<>(bestRow.size());
        for (ChipToken t : bestRow) {
            result.add(t.value);
        }
        return result;
    }

    private boolean approxEqual(double a, double b) {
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

    private void processScannedBar(List<Double> bar) {
        int checkLen = Math.min(4, bar.size());
        if (pendingBar != null && samePrefix(bar, pendingBar, Math.min(checkLen, pendingBar.size()))) {
            pendingStreak++;
        } else {
            pendingBar = new ArrayList<>(bar);
            pendingStreak = 1;
        }

        // Wait for 2 consecutive identical frames (~2.2s) to eliminate OCR flicker
        if (pendingStreak < 2) return;

        // First lock: sync visible history bar into the app
        if (lastConfirmedBar == null) {
            lastConfirmedBar = new ArrayList<>(bar);
            mismatchStreak = 0;
            FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
            return;
        }

        int overlapCompare = Math.min(4, Math.min(bar.size(), lastConfirmedBar.size()));
        if (samePrefix(bar, lastConfirmedBar, overlapCompare)) {
            mismatchStreak = 0;
            return;
        }

        // Detect right-shift k = 1..3 (1 to 3 newly crashed odds pushed onto the left of the bar)
        int detectedShift = -1;
        for (int k = 1; k <= 3; k++) {
            int avail = Math.min(bar.size() - k, lastConfirmedBar.size());
            if (avail < 2) continue;
            int exactMatches = 0;
            for (int j = 0; j < avail; j++) {
                if (approxEqual(bar.get(k + j), lastConfirmedBar.get(j))) {
                    exactMatches++;
                }
            }
            boolean strongMatch = (avail <= 3 && exactMatches == avail)
                || (avail >= 4 && exactMatches >= avail - 1 && approxEqual(bar.get(k), lastConfirmedBar.get(0)));
            if (strongMatch) {
                detectedShift = k;
                break;
            }
        }

        if (detectedShift > 0) {
            lastConfirmedBar = new ArrayList<>(bar);
            mismatchStreak = 0;

            // Emit newly crashed odd(s) in chronological order (oldest new first, newest last)
            for (int idx = detectedShift - 1; idx >= 0; idx--) {
                final double newOdd = bar.get(idx);
                if (idx == 0) {
                    mainHandler.post(() -> {
                        if (lastOddTextView != null) {
                            lastOddTextView.setText(String.format(Locale.US, "After %.2fx ...", newOdd));
                        }
                    });
                }
                FloatingOverlayPlugin.emitOddAdded(newOdd);
            }
        } else {
            // If user navigated to a different table/history, re-anchor cleanly after 3 steady frames
            mismatchStreak++;
            if (mismatchStreak >= 3 && bar.size() >= 4) {
                lastConfirmedBar = new ArrayList<>(bar);
                mismatchStreak = 0;
                FloatingOverlayPlugin.emitHistorySynced(toDoubleArray(bar));
            }
        }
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

    private void createOverlayView() {
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) return;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            dp(260),
            WindowManager.LayoutParams.WRAP_CONTENT,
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
        rootContainer.setBackground(roundedBg("#F20E131D", "#334155", 14));
        rootContainer.setElevation(dp(10));
        rootContainer.addOnLayoutChangeListener((v, l, t, r, b, oldL, oldT, oldR, oldB) -> syncOverlayBounds());

        // Release keyboard focus when user taps outside the overlay
        rootContainer.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_OUTSIDE && isFocusable) {
                hideKeyboardAndReleaseFocus();
            }
            return false;
        });

        // Header Bar (Drag Handle + Auto Toggle + App + Collapse + Close)
        LinearLayout headerBar = new LinearLayout(this);
        headerBar.setOrientation(LinearLayout.HORIZONTAL);
        headerBar.setGravity(Gravity.CENTER_VERTICAL);
        headerBar.setPadding(dp(10), dp(7), dp(7), dp(7));
        headerBar.setBackground(roundedBg("#141B29", "#263244", 12));

        headerTitle = new TextView(this);
        headerTitle.setText("Aviator");
        headerTitle.setTextColor(Color.parseColor("#F8FAFC"));
        headerTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        headerTitle.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        );
        headerBar.addView(headerTitle, titleLp);

        // Live Auto-Record toggle right on the floating overlay header
        autoBtn = new TextView(this);
        autoBtn.setText(autoRecordActive ? "Auto ●" : "Auto");
        autoBtn.setTextColor(Color.parseColor(autoRecordActive ? "#34D399" : "#CBD5E1"));
        autoBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        autoBtn.setTypeface(Typeface.DEFAULT_BOLD);
        autoBtn.setPadding(dp(7), dp(3), dp(7), dp(3));
        autoBtn.setBackground(roundedBg(
            autoRecordActive ? "#064E3B" : "#1E293B",
            autoRecordActive ? "#10B981" : "#334155",
            6
        ));
        LinearLayout.LayoutParams autoLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        autoLp.setMargins(0, 0, dp(4), 0);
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

        TextView openBtn = makeHeaderIconButton("App", "#38BDF8");
        openBtn.setOnClickListener(v -> {
            hideKeyboardAndReleaseFocus();
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(openIntent);
        });
        headerBar.addView(openBtn);

        toggleBtn = makeHeaderIconButton("–", "#CBD5E1");
        toggleBtn.setOnClickListener(v -> {
            isCollapsed = !isCollapsed;
            bodyContainer.setVisibility(isCollapsed ? View.GONE : View.VISIBLE);
            toggleBtn.setText(isCollapsed ? "+" : "–");
            layoutParams.width = isCollapsed ? dp(200) : dp(260);
            if (isCollapsed) {
                hideKeyboardAndReleaseFocus();
            }
            try {
                windowManager.updateViewLayout(rootContainer, layoutParams);
                syncOverlayBounds();
            } catch (Exception ignored) {
            }
        });
        headerBar.addView(toggleBtn);

        TextView closeBtn = makeHeaderIconButton("✕", "#FB7185");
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

        // Expandable Body (Matches APK: Add Odd -> After Odd -> Color, Odd & Range)
        bodyContainer = new LinearLayout(this);
        bodyContainer.setOrientation(LinearLayout.VERTICAL);
        bodyContainer.setPadding(dp(10), dp(9), dp(10), dp(10));

        // 1. Add Odd Input Row
        LinearLayout inputRow = new LinearLayout(this);
        inputRow.setOrientation(LinearLayout.HORIZONTAL);
        inputRow.setGravity(Gravity.CENTER_VERTICAL);

        oddInput = new EditText(this);
        oddInput.setHint("Type odd (1.74)");
        oddInput.setHintTextColor(Color.parseColor("#64748B"));
        oddInput.setTextColor(Color.parseColor("#F8FAFC"));
        oddInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        oddInput.setTypeface(Typeface.MONOSPACE);
        oddInput.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        oddInput.setSingleLine(true);
        oddInput.setPadding(dp(9), dp(6), dp(9), dp(6));
        oddInput.setBackground(roundedBg("#0B0E14", "#334155", 8));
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
            0, dp(36), 1f
        );
        inputLp.setMargins(0, 0, dp(6), 0);
        inputRow.addView(oddInput, inputLp);

        Button addBtn = new Button(this);
        addBtn.setText("Add");
        addBtn.setAllCaps(false);
        addBtn.setTextColor(Color.parseColor("#020617"));
        addBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        addBtn.setTypeface(Typeface.DEFAULT_BOLD);
        addBtn.setPadding(dp(10), 0, dp(10), 0);
        addBtn.setMinWidth(0);
        addBtn.setMinimumWidth(0);
        addBtn.setBackground(roundedBg("#34D399", "#34D399", 8));
        addBtn.setOnClickListener(v -> {
            String raw = oddInput.getText().toString().trim().replace("x", "").replace("X", "");
            try {
                double val = Double.parseDouble(raw);
                if (val >= 1.0 && val <= 1000000.0) {
                    oddInput.setText("");
                    lastOddTextView.setText(String.format(Locale.US, "After %.2fx ...", val));
                    FloatingOverlayPlugin.emitOddAdded(val);
                    hideKeyboardAndReleaseFocus();
                }
            } catch (NumberFormatException ignored) {
            }
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
            dp(54), dp(36)
        );
        inputRow.addView(addBtn, btnLp);
        bodyContainer.addView(inputRow);

        // 2. Prediction Card (After Odd -> Color & Odd -> Range)
        LinearLayout predCard = new LinearLayout(this);
        predCard.setOrientation(LinearLayout.VERTICAL);
        predCard.setBackground(roundedBg("#0B0E14", "#1E293B", 10));
        predCard.setPadding(dp(10), dp(8), dp(10), dp(9));
        LinearLayout.LayoutParams predCardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        predCardLp.setMargins(0, dp(8), 0, 0);

        // After this odd
        lastOddTextView = new TextView(this);
        lastOddTextView.setText("After --");
        lastOddTextView.setTextColor(Color.parseColor("#CBD5E1"));
        lastOddTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        lastOddTextView.setTypeface(Typeface.MONOSPACE);
        lastOddTextView.setPadding(0, 0, 0, dp(6));
        predCard.addView(lastOddTextView);

        View topDivider = new View(this);
        topDivider.setBackgroundColor(Color.parseColor("#1E293B"));
        predCard.addView(topDivider, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        ));

        // Color + Odd Row
        LinearLayout colorOddRow = new LinearLayout(this);
        colorOddRow.setOrientation(LinearLayout.HORIZONTAL);
        colorOddRow.setGravity(Gravity.BOTTOM);
        colorOddRow.setPadding(0, dp(7), 0, dp(7));

        LinearLayout colorCol = new LinearLayout(this);
        colorCol.setOrientation(LinearLayout.VERTICAL);
        TextView colorLbl = new TextView(this);
        colorLbl.setText("Color");
        colorLbl.setTextColor(Color.parseColor("#94A3B8"));
        colorLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        colorCol.addView(colorLbl);

        colorTextView = new TextView(this);
        colorTextView.setText("Blue");
        colorTextView.setTextColor(Color.parseColor("#38BDF8"));
        colorTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        colorTextView.setTypeface(Typeface.DEFAULT_BOLD);
        colorCol.addView(colorTextView);
        colorOddRow.addView(colorCol, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        LinearLayout oddCol = new LinearLayout(this);
        oddCol.setOrientation(LinearLayout.VERTICAL);
        oddCol.setGravity(Gravity.END);
        TextView oddLbl = new TextView(this);
        oddLbl.setText("Odd");
        oddLbl.setTextColor(Color.parseColor("#94A3B8"));
        oddLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        oddLbl.setGravity(Gravity.END);
        oddCol.addView(oddLbl);

        pointTextView = new TextView(this);
        pointTextView.setText("--");
        pointTextView.setTextColor(Color.parseColor("#F8FAFC"));
        pointTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        pointTextView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        pointTextView.setGravity(Gravity.END);
        oddCol.addView(pointTextView);
        colorOddRow.addView(oddCol, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        predCard.addView(colorOddRow);

        View midDivider = new View(this);
        midDivider.setBackgroundColor(Color.parseColor("#1E293B"));
        predCard.addView(midDivider, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(1)
        ));

        // Range Row
        LinearLayout rangeRow = new LinearLayout(this);
        rangeRow.setOrientation(LinearLayout.HORIZONTAL);
        rangeRow.setGravity(Gravity.CENTER_VERTICAL);
        rangeRow.setPadding(0, dp(7), 0, 0);

        TextView rangeLabel = new TextView(this);
        rangeLabel.setText("Range");
        rangeLabel.setTextColor(Color.parseColor("#94A3B8"));
        rangeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        rangeRow.addView(rangeLabel, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        rangeTextView = new TextView(this);
        rangeTextView.setText("--");
        rangeTextView.setTextColor(Color.parseColor("#6EE7B7"));
        rangeTextView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        rangeTextView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        rangeTextView.setGravity(Gravity.END);
        rangeRow.addView(rangeTextView, new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        ));

        predCard.addView(rangeRow);
        bodyContainer.addView(predCard, predCardLp);
        rootContainer.addView(bodyContainer);

        windowManager.addView(rootContainer, layoutParams);
        syncOverlayBounds();
    }

    private TextView makeHeaderIconButton(String label, String colorHex) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.parseColor(colorHex));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setPadding(dp(6), dp(3), dp(6), dp(3));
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
        return Color.parseColor(isRange ? "#6EE7B7" : "#38BDF8");
    }

    private void updateOverlayUi(Intent intent) {
        String pointText = intent.getStringExtra("pointText");
        String colorLabel = intent.getStringExtra("colorLabel");
        String rangeText = intent.getStringExtra("rangeText");
        String lastOddText = intent.getStringExtra("lastOddText");

        if (lastOddTextView != null && lastOddText != null) {
            lastOddTextView.setText(lastOddText);
            if (lastOddText.contains("(Pink)")) {
                lastOddTextView.setTextColor(Color.parseColor("#F472B6"));
            } else if (lastOddText.contains("(Purple)")) {
                lastOddTextView.setTextColor(Color.parseColor("#C084FC"));
            } else if (lastOddText.contains("(Blue)")) {
                lastOddTextView.setTextColor(Color.parseColor("#38BDF8"));
            } else {
                lastOddTextView.setTextColor(Color.parseColor("#CBD5E1"));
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
        <item name="android:background">#0B0E14</item>
        <item name="android:windowBackground">#0B0E14</item>
        <item name="android:statusBarColor">#0B0E14</item>
        <item name="android:navigationBarColor">#0B0E14</item>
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
