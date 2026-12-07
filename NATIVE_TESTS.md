# Native storage regression

The web and Jest tests do not validate the Android/iOS storage implementation.
`.maestro/storage.yaml` checks quest persistence across two process restarts using
the real AsyncStorage package in an installed native build.

Build the **separate test application** using `APP_VARIANT=storage-test` throughout
prebuild/build (Android SDK or macOS/Xcode is required). For example, on a supported
Android development machine with a connected emulator/device:

```sh
npm ci
APP_VARIANT=storage-test npx expo run:android --variant release
maestro test .maestro/storage.yaml
```

For iOS, use `APP_VARIANT=storage-test npx expo run:ios --configuration Release`
on macOS/Xcode, then the same Maestro flow on its supported simulator.
The test ID is `com.orbitmentor.app.storagetest`; normal installations remain
`com.orbitmentor.app`. The flow clears **only the test application's** sandbox.
Never change the flow to the normal application ID on a user's device.

Expected: onboarding finishes, a quest is completed and stays completed after
two stop/launch cycles. The flow then exports a backup, clears the test
application's sandbox (quest no longer completed), pastes the exported copy,
restores it and checks the same state on the quests screen, also after one more
restart. Shared steps live in `.maestro/onboarding.yaml`,
`.maestro/open-quests-tab.yaml` and `.maestro/assert-one-completed.yaml`.

CI: `.github/workflows/android-maestro.yml` builds the storage-test release APK
(x86_64, debug signing key) and runs the flow on an Android emulator. It uploads
`orbitmentor-storage-test-apk` and `orbitmentor-maestro-results` (JUnit,
screenshots, logcat, `environment.txt`) as Actions artifacts.

Verified run (2026-12-07, [Actions run 47923834434](https://github.com/Pawel123j/orbitmentor/actions/runs/47923834434)):
app 1.0.0 (versionCode 1), emulator `sdk_gphone64_x86_64`, Android 15 (API 35,
AE3A.240806.043), Maestro 2.13.0: `1/1 Flow Passed`. This is an emulator result,
not a physical phone. Native permission, disk-full and process-termination
during-write scenarios still need device validation. Jest separately tests corrupt
payloads, unavailable reads, failed writes and serialized write ordering.

SDK 58 bundles for Android/iOS are only JavaScript/asset build checks, not APK/IPA
release builds or device results. The storage-test config does not change defaults
used by normal production builds.
