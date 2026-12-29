# Inspector

**Open a file and see what’s inside, without running it.** Drop in an application, a photo, a spreadsheet, a 3D model or an archive. Inspector recognizes formats by their contents, lets you drill into nested files, and shows raw bytes when it doesn’t have a specialized viewer. Inspection runs locally.

[Download Inspector](https://nicotine.thingcontrol.com/app/inspector/) · [Supported formats and limits](apps/inspector/README.md) · [Build from source](DEVELOPMENT.md)

## Inside a Linux app

This is the **Clock executable for Linux**. Drop it into Inspector and the first file you see is the JavaScript that starts the clock. Open `apps/clock/app.js`, follow the imports into the framework, or select **Bundled files** to see where the bytes went. Choose a pie slice to filter the tree.

This build fits in 979.4 KiB, including the engine and the readable source. Inspector recomputes the indexed hashes so you can check the files against the bundle’s own records.

![Inspector showing Clock’s Linux executable, its size breakdown, file tree and JavaScript entry point](screenshots/clock.png)

## Inside Google Maps for Android

What does a navigation app ask Android for? Open **Maps.apk**, expand **Show requested permissions**, and look for fine, coarse and background location. These are requests recorded in the manifest. Your phone decides which permissions are granted.

This Google Maps build from the Android 15 emulator image declares 50 permissions and contains eight DEX files. Filtering for `classes` finds the compiled code inside 5,499 entries. Inspector reads the package without installing it. The APK is not distributed here.

![Inspector displaying the package name, SDK versions, requested permission count and DEX files in Google Maps 11.129.0103](screenshots/maps.png)

## Why build with Nicotine?

[**Nicotine**](https://github.com/timkay/nicotine) lets you ship a small native runtime and the JavaScript that runs your app. People can inspect the code they actually downloaded. Try opening Inspector in itself, then search for `viewers/zip.js` to see how it read the Google Maps package.

Inspector uses the same file readers and interface on Linux, macOS, Windows, Android and iOS. Platform adapters connect them to the system file picker and native window. A Nicotine APK opens directly to the embedded source tree. Select **APK** to explore the Android package around it.

[Explore the source](apps/inspector/) · [Read the changelog](CHANGELOG.md) · [Third-party notices](apps/inspector/vendor/marked/LICENSE)
