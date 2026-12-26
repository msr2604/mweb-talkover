# 🛠️ Setup

Do this once per emulator or simulator.

## 🤖 Android

You need an emulator with **Google Play** (that's where TalkBack comes from) and the Android SDK's `adb`. Create one in Android Studio's Device Manager: pick any phone, then a system image whose name says **Google Play**.

Do these steps with TalkBack **off**, because TalkBack blocks normal taps and typing:

- [ ] **Open Chrome once** and finish its welcome screens: **Use without an account**, then **No thanks** to notifications.
- [ ] **Turn on TalkBack's speech log:** TalkBack settings → Advanced settings → Developer settings → Log output level → **Verbose**. Confirm the popup.
- [ ] **Stop a popup that blocks the screen:**
  ```bash
  adb shell pm grant com.google.android.marvin.talkback android.permission.POST_NOTIFICATIONS
  ```

Start the emulator (a window is optional):

```bash
emulator -avd <your-avd> -no-window -no-audio &
```

> 💡 If you start with `-no-snapshot-save`, the settings above are kept only if they were saved in an earlier snapshot. When in doubt, boot once normally after setup.

> ⚠️ **New or wiped emulator?** Do the checklist again. A recreated emulator (or "Wipe Data") forgets Chrome's welcome screens and resets TalkBack's Log output level, so sessions won't start.

**Test on Chromium instead of Chrome** (to try a newer browser without signing in to the Play Store). This is newer than 0.3.0, so [install from GitHub](#-use-it-in-your-own-project):
- Install a Chromium build, then run with `TALKOVER_BROWSER_PACKAGE=org.chromium.chrome`.
- Give it the local network permission, or every page fails with `ERR_LOCAL_NETWORK_PERMISSION_MISSING`:
  ```bash
  adb shell pm grant org.chromium.chrome android.permission.ACCESS_LOCAL_NETWORK
  ```

## 🍎 iOS

You need **Xcode 27+** and an **iOS 27+ simulator**.

```bash
xcrun simctl list devices              # find your simulator's UDID
npx talkover build-ios --udid <udid>   # builds the helper test app (about 1 minute)
```

Build again after updating Xcode or reinstalling mweb-talkover (the build lives inside the package folder).

If exactly one simulator is booted, `talkover` uses it. Otherwise pass `--udid`. A simulator that is off gets booted for you (this adds about 30 s).

## 📦 Use it in your own project

```bash
npm install mweb-talkover
npx talkover --help
```

Run `npx talkover` in the folder where you installed it. Anywhere else, npm fetches a different package that is also called `talkover`.

For changes that are not released yet, install from GitHub: `npm install github:msr2604/mweb-talkover`.

## 🩺 Common problems

| 😖 What you see | ✅ What to do |
|---|---|
| Android: `its speech is not in the log` | Set TalkBack's Log output level to **Verbose** (see above). |
| Android: `did not notice the swipe`, or `took the swipe for a finger exploring` | The computer is too busy, or TalkBack is frozen. Close other heavy programs and run it again. |
| Android: gestures do nothing | Make sure `~/.emulator_console_auth_token` exists. The emulator creates it on first start. |
| Android: `focus did not get to the page` | Chrome's welcome screens or a popup may be in front. Open Chrome once with TalkBack off and close them. |
| `adb not found` | Set `ANDROID_HOME` to your Android SDK folder. |
| Android: TalkBack is stuck on after a crash | `adb shell settings put secure accessibility_enabled 0` |
| iOS: `iOS runner is not built yet` | Run `npx talkover build-ios --udid <udid>`. |
| iOS: the first session takes a minute | That's normal. Xcode starts its test runner the first time. |
| iOS: focus starts on Safari's address bar | Use `talkover:browser.navigate` to open pages. It turns VoiceOver on after the page loads, so focus starts in the page. |
| iOS: `has not loaded accessibility`, or the runner stops (`xcodebuild exit 65`) | Safari's accessibility gets stuck after many sessions on one boot. Restart the simulator: `xcrun simctl shutdown <udid>`, then run again. |
| iOS: `Failed to send moveForward command` | VoiceOver wasn't ready. The server already retries once. If it still fails, restart the simulator. |
| `port 4382 is in use` | A `talkover serve` is still running. Stop it, or use it with `--endpoint ws://127.0.0.1:4382/session`. |
| `a session is already active` | Only one script can drive a phone at a time. Close the other one. |
| The page won't load on Android | The emulator reaches your Mac at `10.0.2.2`, not `localhost`. The easy way: let talkover serve the folder with `--serve <folder>`. |
