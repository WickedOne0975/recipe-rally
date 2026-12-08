// Firebase Analytics (Google Analytics for the Android app).
//
// Screen views are logged from App.tsx whenever the tab changes; key events
// (recipe added, meal planned, Pro purchased) are logged from the billing
// module and the app shell. Every call is a native-only no-op on the web and
// is wrapped in try/catch, so analytics can never break the app.
//
// TO-REPLACE — android/app/google-services.json is a placeholder with fake
// values. James must create a Firebase project, register the Android app
// (package com.reciperally.app), and replace that file with the real one
// from the Firebase console. Until then Firebase fails to initialise and
// these calls silently do nothing. See files/play-store-setup-guide.md.
import { isNative } from "./native";

/** Log a screen view. Native only; no-op on the web. */
export async function logScreen(screenName: string): Promise<void> {
  if (!isNative) return;
  try {
    const { FirebaseAnalytics } = await import("@capacitor-firebase/analytics");
    await FirebaseAnalytics.setCurrentScreen({ screenName });
  } catch (err) {
    console.warn("[analytics] setCurrentScreen failed:", err);
  }
}

/** Log a custom event with string/number params. Native only; no-op on the web. */
export async function logAppEvent(
  name: string,
  params?: Record<string, string | number>,
): Promise<void> {
  if (!isNative) return;
  try {
    const { FirebaseAnalytics } = await import("@capacitor-firebase/analytics");
    await FirebaseAnalytics.logEvent({ name, params });
  } catch (err) {
    console.warn("[analytics] logEvent failed:", err);
  }
}
