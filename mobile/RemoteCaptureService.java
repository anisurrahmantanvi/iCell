package com.iconnecto.call;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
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
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Shares the screen while a remote help session runs. Android shows its own permission box first, and this service
 * keeps a notification with a Stop button on screen the whole time. Pictures are small JPEGs sent a few times a second.
 */
public class RemoteCaptureService extends Service {
  interface Sink {
    void onFrame(String base64, int w, int h);
    void onStopped(String reason);
  }

  static final String ACTION_START = "com.iconnecto.call.REMOTE_START";
  static final String ACTION_STOP = "com.iconnecto.call.REMOTE_STOP";
  static final String ACTION_SET = "com.iconnecto.call.REMOTE_SET";
  private static final String CHANNEL = "remote_support";
  private static final int NOTIF_ID = 4711;

  static volatile Sink sink;
  static volatile boolean running = false;

  private MediaProjection projection;
  private VirtualDisplay display;
  private ImageReader reader;
  private HandlerThread thread;
  private Handler handler;
  private volatile long lastAt = 0;
  private int fps = 4, width = 540, quality = 50, realW, realH, dpi;

  @Override
  public IBinder onBind(Intent intent) { return null; }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    String action = intent == null ? null : intent.getAction();
    if (ACTION_STOP.equals(action)) { stopAll("stopped from the notification"); return START_NOT_STICKY; }
    if (ACTION_SET.equals(action)) {
      readOpts(intent);
      if (reader != null) rebuild();
      return START_NOT_STICKY;
    }
    if (!ACTION_START.equals(action)) { stopSelf(); return START_NOT_STICKY; }

    readOpts(intent);
    startForegroundNow();
    int code = intent.getIntExtra("code", 0);
    Intent data = intent.getParcelableExtra("data");
    if (data == null) { stopAll("no permission"); return START_NOT_STICKY; }
    try {
      MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
      projection = mpm.getMediaProjection(code, data);
      thread = new HandlerThread("icell-remote-capture");
      thread.start();
      handler = new Handler(thread.getLooper());
      projection.registerCallback(new MediaProjection.Callback() {
        @Override public void onStop() { stopAll("screen sharing ended"); }
      }, handler);
      DisplayMetrics m = new DisplayMetrics();
      ((WindowManager) getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(m);
      realW = m.widthPixels; realH = m.heightPixels; dpi = m.densityDpi;
      rebuild();
      running = true;
    } catch (Exception e) {
      stopAll("could not start");
    }
    return START_NOT_STICKY;
  }

  private void readOpts(Intent i) {
    fps = Math.max(1, Math.min(10, i.getIntExtra("fps", fps)));
    width = Math.max(240, Math.min(1080, i.getIntExtra("width", width)));
    quality = Math.max(20, Math.min(85, i.getIntExtra("quality", quality)));
  }

  private void rebuild() {
    final int w = Math.min(width, realW);
    final int h = Math.max(2, Math.round((float) w * realH / realW));
    if (reader != null) { reader.setOnImageAvailableListener(null, null); reader.close(); }
    reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2);
    reader.setOnImageAvailableListener(r -> onImage(r, w, h), handler);
    if (display == null) {
      display = projection.createVirtualDisplay("icell-remote", w, h, dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
    } else {
      display.resize(w, h, dpi);
      display.setSurface(reader.getSurface());
    }
  }

  private void onImage(ImageReader r, int w, int h) {
    Image img = null;
    try {
      DisplayMetrics cur = new DisplayMetrics();
      ((WindowManager) getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(cur);
      if (cur.widthPixels != realW || cur.heightPixels != realH) {
        // The phone was turned: make the picture match the new shape.
        realW = cur.widthPixels; realH = cur.heightPixels;
        handler.post(this::rebuild);
        img = r.acquireLatestImage();
        return;
      }
      img = r.acquireLatestImage();
      if (img == null) return;
      long now = System.currentTimeMillis();
      if (now - lastAt < 1000L / fps) return;
      lastAt = now;
      Image.Plane p = img.getPlanes()[0];
      ByteBuffer buf = p.getBuffer();
      int pixelStride = p.getPixelStride();
      int rowPadding = p.getRowStride() - pixelStride * w;
      Bitmap bmp = Bitmap.createBitmap(w + rowPadding / pixelStride, h, Bitmap.Config.ARGB_8888);
      bmp.copyPixelsFromBuffer(buf);
      Bitmap crop = Bitmap.createBitmap(bmp, 0, 0, w, h);
      ByteArrayOutputStream out = new ByteArrayOutputStream(48 * 1024);
      crop.compress(Bitmap.CompressFormat.JPEG, quality, out);
      if (crop != bmp) crop.recycle();
      bmp.recycle();
      Sink s = sink;
      if (s != null) s.onFrame(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP), w, h);
    } catch (Exception ignored) {
      // a dropped picture is fine
    } finally {
      if (img != null) img.close();
    }
  }

  private void startForegroundNow() {
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Remote assistance", NotificationManager.IMPORTANCE_DEFAULT);
      ch.setSound(null, null);
      nm.createNotificationChannel(ch);
    }
    Intent stop = new Intent(this, RemoteCaptureService.class).setAction(ACTION_STOP);
    PendingIntent stopPi = PendingIntent.getService(this, 1, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent openPi = PendingIntent.getActivity(this, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    b.setSmallIcon(getApplicationInfo().icon)
        .setContentTitle("iCell remote assistance is ON")
        .setContentText("Someone you allowed can see your screen. Tap STOP to end it.")
        .setOngoing(true)
        .setContentIntent(openPi)
        .addAction(new Notification.Action.Builder(null, "STOP", stopPi).build());
    Notification n = b.build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
    else startForeground(NOTIF_ID, n);
  }

  private void stopAll(String reason) {
    RemoteState.clear();
    running = false;
    Sink s = sink;
    try { if (display != null) display.release(); } catch (Exception ignored) {}
    display = null;
    try { if (reader != null) { reader.setOnImageAvailableListener(null, null); reader.close(); } } catch (Exception ignored) {}
    reader = null;
    try { if (projection != null) projection.stop(); } catch (Exception ignored) {}
    projection = null;
    if (thread != null) { thread.quitSafely(); thread = null; }
    stopForeground(true);
    stopSelf();
    if (s != null) s.onStopped(reason);
  }

  @Override
  public void onDestroy() {
    RemoteState.clear();
    running = false;
    super.onDestroy();
  }
}
