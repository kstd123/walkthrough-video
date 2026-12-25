# Lumo Inbox for Android Emulator

This offline Android app shows six fictional messages. Tap **Filter** to see **Unread only** and three messages. The app needs no permissions, accounts or network access.

## Record a disposable emulator

Run these commands from the repository root on macOS or Linux. Use Node 22.20+, a JDK 17 toolchain, a local Chromium browser with WebCodecs, and a dedicated booted Android emulator with an AVC encoder. Set `ANDROID_HOME` to an SDK with Platform 35, Build Tools 35.0.0 and Platform Tools. If the checkout has no dependencies, run `npm ci --ignore-scripts` first.

```sh
npm run build
cli=packages/cli/dist/cli.mjs
adb="$ANDROID_HOME/platform-tools/adb"
node "$cli" mobile doctor --platform android
```

Choose the serial of the disposable emulator from that list. The build script creates an APK locally with a temporary signing key and never installs it. Install it only on a fresh test emulator. A new build uses a different key.

```sh
serial='REPLACE_WITH_TEST_EMULATOR_SERIAL'
build=$(mktemp -d)
node examples/mobile/android/build.mjs "$build/Lumo.apk" &&
  "$adb" -s "$serial" install "$build/Lumo.apk" &&
  WV_OFFLINE=1 node "$cli" mobile run --platform android --device "$serial" \
    --app dev.walkthrough.lumo --task 'Tap Filter, then show Unread only' \
    --frames --out scratch/lumo-android
```

Inspect the movie, `mobile-story.json` and `render-report.json` in the output directory. The expected result must be absent before the tap. To repeat, stop only the sample app with `"$adb" -s "$serial" shell am force-stop dev.walkthrough.lumo` and rerun the recording command with an unused output directory.

## Show both states

The [two-step plan](filter.json) filters the inbox and returns to all messages. It covers the top 4.5% of the screen to hide the status bar on the test Pixel 6. Check the fit on other displays. Start with the unfiltered inbox.

```sh
WV_OFFLINE=1 node "$cli" mobile run --platform android --device "$serial" \
  --app dev.walkthrough.lumo --plan examples/mobile/android/filter.json \
  --frames --out scratch/lumo-android-roundtrip
```

## Try Git-based selection

If your working changes introduce the filter in [LumoActivity.java](LumoActivity.java), preview the plan without touching the emulator.

```sh
node "$cli" mobile plan --platform android --working --task 'Record the new filter'
```

Look for `text:Filter` → `text:Unread only`. To record the change, replace the explicit task above with `--working --task 'Record the new filter'`. Use a build matching the code. A clean checkout needs the explicit task or a `--base` that predates the feature.

The recorder targets one serial and captures the primary screen. Use a clean test profile with notifications silenced. A physical phone needs separate user approval and matching `--device` and `--confirm-device` values.
