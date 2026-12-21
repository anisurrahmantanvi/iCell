package com.iconnecto.call;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Lets a helper touch, swipe, press Back/Home/Recents and type, but ONLY while RemoteState says the owner allowed it.
 * The person must turn this service on themselves in Android Accessibility settings. It does nothing on its own:
 * it listens to no screen content and acts only when the iCell page asks, inside an allowed session.
 */
public class RemoteControlService extends AccessibilityService {
  private static volatile RemoteControlService instance;

  static boolean running() { return instance != null; }

  @Override
  protected void onServiceConnected() {
    super.onServiceConnected();
    instance = this;
  }

  @Override
  public void onDestroy() {
    if (instance == this) instance = null;
    super.onDestroy();
  }

  @Override
  public boolean onUnbind(android.content.Intent intent) {
    if (instance == this) instance = null;
    return super.onUnbind(intent);
  }

  @Override
  public void onAccessibilityEvent(AccessibilityEvent event) {
    // Intentionally empty: iCell does not read the screen through this service.
  }

  @Override
  public void onInterrupt() {}

  private int[] size() {
    DisplayMetrics m = new DisplayMetrics();
    WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
    wm.getDefaultDisplay().getRealMetrics(m);
    return new int[] { m.widthPixels, m.heightPixels };
  }

  static boolean tap(double x, double y) {
    RemoteControlService s = instance;
    if (s == null || !RemoteState.control() || Build.VERSION.SDK_INT < 24) return false;
    int[] d = s.size();
    Path p = new Path();
    p.moveTo((float) (x * d[0]), (float) (y * d[1]));
    return s.dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, 60)).build(), null, null);
  }

  static boolean swipe(double x1, double y1, double x2, double y2, long ms) {
    RemoteControlService s = instance;
    if (s == null || !RemoteState.control() || Build.VERSION.SDK_INT < 24) return false;
    int[] d = s.size();
    Path p = new Path();
    p.moveTo((float) (x1 * d[0]), (float) (y1 * d[1]));
    p.lineTo((float) (x2 * d[0]), (float) (y2 * d[1]));
    long dur = Math.max(80, Math.min(1500, ms));
    return s.dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, dur)).build(), null, null);
  }

  static boolean nav(String action) {
    RemoteControlService s = instance;
    if (s == null || !RemoteState.control()) return false;
    switch (action) {
      case "back": return s.performGlobalAction(GLOBAL_ACTION_BACK);
      case "home": return s.performGlobalAction(GLOBAL_ACTION_HOME);
      case "recents": return s.performGlobalAction(GLOBAL_ACTION_RECENTS);
      default: return false;
    }
  }

  /** Adds text to the field that has the cursor. Password fields are refused: the owner must type those themselves. */
  static boolean text(String value) {
    RemoteControlService s = instance;
    if (s == null || !RemoteState.type() || value == null || value.isEmpty()) return false;
    AccessibilityNodeInfo root = s.getRootInActiveWindow();
    if (root == null) return false;
    AccessibilityNodeInfo f = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
    if (f == null || !f.isEditable() || f.isPassword()) return false;
    CharSequence cur = f.getText();
    boolean hint = Build.VERSION.SDK_INT >= 26 && f.isShowingHintText();
    String base = (cur == null || hint) ? "" : cur.toString();
    Bundle b = new Bundle();
    b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, base + value);
    return f.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b);
  }
}
