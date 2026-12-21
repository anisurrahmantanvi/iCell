package com.iconnecto.call;

/**
 * What the phone itself allows for remote help right now. The page switches these on only while the owner has
 * allowed them, and each one switches itself off at its end time. If iCell is closed or restarted they are gone,
 * so remote touch and typing cannot outlive a session.
 */
final class RemoteState {
  private RemoteState() {}
  static volatile long controlUntil = 0;
  static volatile long typeUntil = 0;

  static boolean control() { return System.currentTimeMillis() < controlUntil; }
  static boolean type() { return System.currentTimeMillis() < typeUntil; }
  static void clear() { controlUntil = 0; typeUntil = 0; }
}
