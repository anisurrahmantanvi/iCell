package com.iconnecto.call;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The bridge between the iCell page and the phone for remote help (screen pictures, touch, typing). Nothing here runs without the page asking. */
@CapacitorPlugin(name = "RemoteSupport")
public class RemoteSupportPlugin extends Plugin implements RemoteCaptureService.Sink {

  @Override
  public void load() {
    RemoteCaptureService.sink = this;
  }

  @Override
  public void onFrame(String base64, int w, int h) {
    JSObject o = new JSObject();
    o.put("data", base64);
    o.put("w", w);
    o.put("h", h);
    notifyListeners("frame", o);
  }

  @Override
  public void onStopped(String reason) {
    RemoteState.clear();
    JSObject o = new JSObject();
    o.put("reason", reason);
    notifyListeners("stopped", o);
  }

  @PluginMethod
  public void status(PluginCall call) {
    JSObject r = new JSObject();
    r.put("accessibility", RemoteControlService.running());
    r.put("sdk", Build.VERSION.SDK_INT);
    r.put("model", Build.MANUFACTURER + " " + Build.MODEL);
    r.put("android", Build.VERSION.RELEASE);
    call.resolve(r);
  }

  @PluginMethod
  public void openAccessibilitySettings(PluginCall call) {
    Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    getContext().startActivity(i);
    call.resolve();
  }

  @PluginMethod
  public void startCapture(PluginCall call) {
    MediaProjectionManager m = (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
    startActivityForResult(call, m.createScreenCaptureIntent(), "captureResult");
  }

  @ActivityCallback
  private void captureResult(PluginCall call, ActivityResult result) {
    if (call == null) return;
    if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
      call.reject("denied");
      return;
    }
    RemoteCaptureService.sink = this;
    Intent i = new Intent(getContext(), RemoteCaptureService.class).setAction(RemoteCaptureService.ACTION_START);
    i.putExtra("code", result.getResultCode());
    i.putExtra("data", result.getData());
    i.putExtra("fps", call.getInt("fps", 4));
    i.putExtra("width", call.getInt("width", 540));
    i.putExtra("quality", call.getInt("quality", 50));
    ContextCompat.startForegroundService(getContext(), i);
    call.resolve();
  }

  @PluginMethod
  public void setCapture(PluginCall call) {
    if (!RemoteCaptureService.running) { call.resolve(); return; }
    Intent i = new Intent(getContext(), RemoteCaptureService.class).setAction(RemoteCaptureService.ACTION_SET);
    i.putExtra("fps", call.getInt("fps", 4));
    i.putExtra("width", call.getInt("width", 540));
    i.putExtra("quality", call.getInt("quality", 50));
    getContext().startService(i);
    call.resolve();
  }

  @PluginMethod
  public void stopCapture(PluginCall call) {
    if (RemoteCaptureService.running) {
      getContext().startService(new Intent(getContext(), RemoteCaptureService.class).setAction(RemoteCaptureService.ACTION_STOP));
    }
    call.resolve();
  }

  @PluginMethod
  public void arm(PluginCall call) {
    long until = call.getData().optLong("untilMs", 0);
    long cap = System.currentTimeMillis() + 60L * 60_000L; // never longer than an hour, whatever the page says
    until = Math.min(until, cap);
    RemoteState.controlUntil = Boolean.TRUE.equals(call.getBoolean("control", false)) ? until : 0;
    RemoteState.typeUntil = Boolean.TRUE.equals(call.getBoolean("type", false)) ? until : 0;
    call.resolve();
  }

  @PluginMethod
  public void disarm(PluginCall call) {
    RemoteState.clear();
    call.resolve();
  }

  @PluginMethod
  public void tap(PluginCall call) {
    RemoteControlService.tap(call.getDouble("x", 0.0), call.getDouble("y", 0.0));
    call.resolve();
  }

  @PluginMethod
  public void swipe(PluginCall call) {
    RemoteControlService.swipe(call.getDouble("x1", 0.0), call.getDouble("y1", 0.0), call.getDouble("x2", 0.0), call.getDouble("y2", 0.0), call.getInt("ms", 300));
    call.resolve();
  }

  @PluginMethod
  public void text(PluginCall call) {
    RemoteControlService.text(call.getString("value", ""));
    call.resolve();
  }

  @PluginMethod
  public void nav(PluginCall call) {
    RemoteControlService.nav(call.getString("action", ""));
    call.resolve();
  }
}
