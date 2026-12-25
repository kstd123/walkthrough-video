# Lumo Inbox for iOS Simulator

A small, offline SwiftUI app with five sample messages. Tapping **Filter** reveals **Unread only** and leaves three messages. No accounts, network calls or third-party libraries.

## Record the sample

Use a Mac with full Xcode 16 or later, a dedicated booted iOS 17+ simulator, Node 22.20+ and a local Chromium browser with WebCodecs. Run from the repository root. If this checkout has no dependencies, first run `npm ci --ignore-scripts`.

```sh
npm run build
cli=packages/cli/dist/cli.mjs
node "$cli" mobile doctor --platform ios
```

Choose the UDID of a disposable iPhone simulator from that list. The build script only compiles Lumo. The next command installs it on the selected simulator. Xcode installs a separate UI test runner during recording.

```sh
sim='REPLACE_WITH_TEST_SIMULATOR_UDID'
build=$(mktemp -d)
sh examples/mobile/ios/build-simulator.sh "$build" &&
  xcrun simctl install "$sim" "$build/Lumo.app" &&
  WV_OFFLINE=1 node "$cli" mobile run --platform ios --device "$sim" \
    --app org.walkthroughvideo.Lumo --task 'Tap Filter, then show Unread only' \
    --frames --out scratch/lumo-ios
```

Review the movie, `mobile-story.json` and `render-report.json` in the output directory. The expected result must be absent before the tap. To repeat this disposable demo, terminate **only** Lumo with `xcrun simctl terminate "$sim" org.walkthroughvideo.Lumo`, then run the recording command with a new output directory.

## Try Git-based selection

When your comparison actually adds the filter in [Lumo.swift](Lumo.swift), preview the selection without starting Xcode.

```sh
node "$cli" mobile plan --platform ios --working --task 'Record the new filter'
```

Check for `id:filter` → `id:unread-result`. To record that change, replace the explicit task in the run command with `--working --task 'Record the new filter'`. A clean checkout has no working changes. Use the explicit task above or specify the relevant `--base` for a committed change. Install a build that matches the selected code.

## Device boundaries

This sample build targets the simulator only. Recording an authorized physical device requires a matching installed app, a paired and trusted Mac, Developer Mode and working local signing for a dedicated XCTest runner. The CLI requires matching `--device` and `--confirm-device`, plus `--team` and a distinct `--runner` bundle ID. Xcode appends `.xctrunner` to the base runner identifier. The CLI does not register devices or request provisioning updates.

The helper app can remain installed after a run. Recording instructions reach the helper through a temporary test environment. Use a dedicated test account, silence notifications and review the entire film before sharing.
