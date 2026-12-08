// Platform detection for the native (Capacitor) build vs the open web.
// Every native-only feature in this app is gated behind `isNative`, so the
// web build at reciperally.com behaves exactly as before.
import { Capacitor } from "@capacitor/core";

/** True when running inside the Capacitor Android (or iOS) shell. */
export const isNative = Capacitor.isNativePlatform();

/** True when running inside the Capacitor Android shell. */
export const isAndroid = Capacitor.getPlatform() === "android";

/** True when running in a plain browser (the open web). */
export const isWeb = !isNative;
