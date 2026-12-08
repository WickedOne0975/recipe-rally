#!/usr/bin/env python3
"""Re-apply the AdMob Kotlin patch after `npm ci` / reinstalling node_modules.

Why: @capacitor-community/admob 8.5.1 declares its own buildscript with AGP
8.13.0 + the `kotlin-android` plugin. The root project uses AGP 9.4.1, and
AGP 9.x has built-in Kotlin support: applying `com.android.library`
auto-registers the `kotlin` extension, so the explicit
`apply plugin: 'kotlin-android'` then fails with "Cannot add extension with
name 'kotlin', as there is an extension already registered with that name."
Removing the apply (and the `kotlinOptions` block it provided — the Java 21
target is already set via compileOptions) lets AGP 9.4.1 compile the
module's Kotlin sources with its built-in support.

This file lives in node_modules, so `npm ci` wipes it. Run this script after
every reinstall, before building:
    python3 scripts/apply-admob-patch.py
It is idempotent: if the patch is already applied it reports that and
changes nothing.
"""
import sys
from pathlib import Path

TARGET = (
    Path(__file__).resolve().parent.parent
    / "node_modules/@capacitor-community/admob/android/build.gradle"
)
APPLY_LINE = "apply plugin: 'kotlin-android'\n"
KOTLIN_OPTIONS_BLOCK = (
    "    kotlinOptions {\n"
    "        jvmTarget = JavaVersion.VERSION_21\n"
    "    }\n"
)


def main() -> int:
    if not TARGET.exists():
        print(f"Not found (run `npm ci` first): {TARGET}", file=sys.stderr)
        return 1
    text = TARGET.read_text()
    changed = []
    if APPLY_LINE in text:
        text = text.replace(APPLY_LINE, "", 1)
        changed.append("removed apply plugin: 'kotlin-android'")
    if KOTLIN_OPTIONS_BLOCK in text:
        text = text.replace(KOTLIN_OPTIONS_BLOCK, "", 1)
        changed.append("removed kotlinOptions { jvmTarget = VERSION_21 } block")
    if not changed:
        print("AdMob patch already applied; nothing to do.")
        return 0
    TARGET.write_text(text)
    print("Applied AdMob Kotlin patch to " + str(TARGET) + ":")
    for c in changed:
        print("  - " + c)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
