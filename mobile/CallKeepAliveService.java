package com.iconnecto.call;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps iCell alive while a call is running and you step out of the app (Back, Home, another app), so the call goes on.
 * Android requires a visible notification for this; it disappears when the call ends.
 */
public class CallKeepAliveService extends Service {
  static final String ACTION_STOP = "com.iconnecto.call.KEEPALIVE_STOP";
  private static final String CHANNEL = "call_in_progress";
  private static final int ID = 4712;

  @Override
  public IBinder onBind(Intent intent) { return null; }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent != null && ACTION_STOP.equals(intent.getAction())) {
      stopForeground(true);
      stopSelf();
      return START_NOT_STICKY;
    }
    boolean video = intent != null && intent.getBooleanExtra("video", false);
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Call in progress", NotificationManager.IMPORTANCE_LOW);
      nm.createNotificationChannel(ch);
    }
    Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi = PendingIntent.getActivity(this, 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    b.setSmallIcon(getApplicationInfo().icon)
        .setContentTitle("iCell call in progress")
        .setContentText("Tap to return to the call")
        .setOngoing(true)
        .setContentIntent(pi);
    Notification n = b.build();
    try {
      if (Build.VERSION.SDK_INT >= 30) {
        int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE | (video ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA : 0);
        startForeground(ID, n, type);
      } else {
        startForeground(ID, n);
      }
    } catch (Exception e) {
      // Not allowed right now (for example a missing permission): the call simply behaves as before.
      stopSelf();
    }
    return START_NOT_STICKY;
  }
}
