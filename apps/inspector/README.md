# Inspector

Android APKs are recognized from a root AndroidManifest.xml. Inspector reads
the compiled manifest for the package, version, SDK levels and requested
permissions. Permissions are declarations, not evidence of a grant. Open
entries in memory or use the raw view. A valid Android source bundle at
`assets/app.nic` opens directly in the Nicotine source browser. Select APK
to inspect its wrapper. Unpacked totals use logical entry sizes. Engine counts
the packaged libnicotine.so files across ABIs. Source hashes do not authenticate
the APK signer or its native libraries.

Selecting a `.app` inventories every file, including hidden resources,
launchers, icons and code-signature data. Total bytes is the sum of logical file
sizes and symbolic-link sizes; links are not followed or counted as another copy
of their target. Filesystem allocation and extended attributes are separate from
this total. Details lists the complete inventory. Source verification still uses
the indexed modules. Successful bundle opens do not display a toast.

Mac packages use `Contents/Resources/<title>.nic` for the reviewable source
and `Contents/MacOS/<title>` for the engine. Both filenames preserve spaces
in the entry component's title. Inspector inventories the adjacent
`<title>.nic` symlink without following it. It reads the source and engine as
data, verifies source hashes and the companion's engine hash when declared,
and keeps engine size separate from source size. Older packages with
loose indexed modules remain supported. Run
`node tests/test_inspector_macos_companion.cjs` against the local build to check
source discovery, engine accounting, and detection of an altered engine.

Open any file without running its code. Dedicated FileViewer subclasses handle text, JSON, tables, checksum lists, images, executables, archives, documents, certificates and media; unknown formats retain raw bytes and hashes. A single window contains a file
tree, a source/image viewer, and a details drawer. The engine has its own size;
every indexed file shows its byte size and payload offset. The drawer includes
exact byte counts, hashes, component metadata, and the complete in-memory index.
Format-5 files occupy separate records in one expanded archive; shared framework
files have one real path used by all their consumers.

JSON raw views offer Pretty in place of Wrap, including `.json`, `.geojson`,
`.ipynb`, `.har`, `.jsonl` and `.ndjson`. Formatting changes whitespace only,
preserving number spelling, string escapes and duplicate keys. Find, Copy and
line numbers use the displayed text. The button switches to Raw while formatted
text is shown; clicking Raw restores the original.
Invalid data remains unchanged with an error message. Formatting requires a
complete preview up to 1 MiB. Source code and other files retain Wrap.

Inspector 0.1.46 and Inspector 0.1.30 use this JSON formatter in their
shared browser UI. JavaScript Pretty formatting and the bundled js-beautify
library have been removed; source is shown unchanged. The folder chooser is
labeled “Choose a folder” rather than implying that only macOS apps can be opened.

Validation on 2026-10-10:

```sh
NICOTINE_PLAYWRIGHT=/path/to/playwright node tests/test_inspector.cjs
python3 tests/test_inspector_gui.py
```

The reader/browser suite and native Linux GTK/WebKit packaged-app suite passed.
Browser checks cover JSON formatting, preserved tokens, JSON Lines, invalid data,
and restoring raw text. The native suite checks source Wrap and packaged assets.
Windows and macOS were not executed in this validation pass.
These results cover source and temporary test packages; release artifacts were
not rebuilt or published as part of this documentation/commit pass.

Nicotine apps inside ZIP, Gzip/Tar and DMG downloads open directly in the bundle
view. The size row shows each outer container, in order, followed by Engine,
Bundled files and the usual package statistics. Each container size opens its
original archive view, including files outside the app. Details distinguishes
wrapper hashes from payload hashes. Other archives retain their ordinary view.
Inspector 0.1.54 also recognizes a single executable/source bundle accompanied by
README, license or other files. Archives containing multiple candidate bundles
remain archive views rather than silently choosing one. Candidate scanning is
bounded to 16 plausible files and 32 MiB total. The outer archive remains browsable.
The container regression checks now cover every local release DMG, comparing
indexed source names, lengths and hashes against its corresponding .app; browser
checks open the real Inspector DMG through to the entry source and size chart.

Recognition follows at most eight nested containers and limits expansion to
32 MiB. DMG support reads UDIF raw/zlib blocks and a single HFS+ partition in
memory; it does not mount disks or follow symlinks. APFS, other DMG compression
methods and HFS+ overflow extents remain unsupported and report the limitation.

Browser-style Back and Forward buttons sit at the far left of the header. They
restore inspected documents and selected files, including nested archive views.
Opening a different document clears Forward history. Launch is disabled when
navigating history because the native launch target belongs to the latest
disk selection.

Run `node tests/test_inspector_containers.cjs [path-to-nicotine-executable]` for
archive recognition, size accounting and malformed-input checks. It also checks
all real DMGs when present in `build/macos`. The browser checks in
`tests/test_inspector.cjs` cover navigation, wrapper access and layout. The
shared browser code is tested on Linux; native Windows and macOS UI validation
for this change is pending.

Drag the divider beside the file directory to resize it. The width is saved in
the browser's `inspector-view` preferences and restored on relaunch. Focus the
divider to use Left/Right arrows (Shift for larger steps), Home or End. Files
appears before Lines in the package statistics.

From the repository root:

```sh
python3 tools/build.py --app inspector
./build/linux/inspector ./build/linux/clock
```

For development, invoke the runtime directly:

```sh
build/linux/nicotine-dev apps/inspector/app.js
```

On Windows use `build\windows\inspector.exe`. On macOS open the
Inspector `.app`, or run the packaged `inspector` in the macOS build.
No `run-*` wrappers are needed.

## Inspection

The native file picker remembers its last directory separately from the last
opened file. Choosing a file or browsing and cancelling saves the directory;
reopening the picker and restarting Inspector restore it. Reopening the saved
file at startup does not overwrite a newer browsed directory. Older settings
containing only a file path migrate to that file's parent directory. These values
are stored as `path` and `pickerDirectory` in the Inspector user-data directory's
`inspection.json`, independent of the executable's location.

GTK uses the chooser's current folder, macOS uses NSOpenPanel's directory URL,
and Windows uses the common item dialog (`IFileOpenDialog`), including its
folder-change events, so cancelling still keeps the browsed directory.
The Windows chooser is owned by Inspector's window, even when another window
is active. Folder-event errors are logged, and COM initialization, event
registration and object ownership are balanced on cancellation and failure.
The overview and Details show the selected app's version and recorded runtime
version. Source-only updates contain no runtime. Older bundles without a recorded
engine version display "Not recorded"; inspecting a file never executes it.
The shared metadata grid resets drawer label margins and aligns first text
baselines, including multiline values. Inspector 0.1.4 covers both fixes. State
and mocked adapter-protocol tests cover all three systems; native GUI verification
remains pending under this session's display/socket restrictions.

Use Open file (including SHA256SUMS and BUILDINFO.json), drag a file into the window, or select Open macOS
.app folder from the menu. Linux and Windows executables and macOS standalone
bundles can be inspected on any supported OS. ZIP, TAR, gzip and supported HFS+ DMG contents can be browsed in memory without mounting. Inspection never starts code. The Launch button is always visible and becomes enabled for a recognized Nicotine package or native executable for the current OS. Clicking it immediately starts the original file; `.nic` bundles use the installed Nicotine runtime, while executables and `.app` folders go through the OS adapter. The Inspector does not verify publisher signatures or certify an app as safe.

Universal `.run` files open as ZIP archives. Select `app/<name>.nic` to browse
the app's source, `__main__.py` to read the Python launcher, or a file under
`runtimes/` to inspect that engine. **Back** returns to the archive. Runtime
license records are read from native images, never from the surrounding
compressed archive. Nothing is extracted to disk or executed during inspection.

Use the borderless copy icon to the left of the selected file's name to copy the displayed path,
including while previewing images or other file formats. Bundled files use their
original path within the bundle; the separate **Copy** button copies source text.
Messages appear in a dismissible overlay at the bottom right, leaving the file
view's layout and scroll position unchanged.

Source is selectable and searchable, with optional wrapping. Right-click a
relative path in source, such as `./lib/checksum.js`, to open that file from the
same inspected bundle. **Preview** shows the file-type viewer: images with
dimensions, structured JSON, tables, or format information. **Raw content**
returns to source text or hexadecimal bytes (SVG retains readable source).
Preview/Raw content, Wrap, and Copy have hover hints; the first two describe
their current action. Names and inspected source use DOM text nodes rather
than HTML injection. A CSP blocks networking, forms, and external resources.
The interface uses no CDN, server, or downloaded JavaScript.

Hash matches prove consistency with the embedded directory, not publisher identity
or safety. Native signatures are not verified. Signature-envelope bytes can be
identified on PE files; signing can also alter engine bytes and produce an engine
hash mismatch. Malformed ranges, traversal paths, missing aliases, invalid UTF-8
source, and oversized inputs are rejected. Inspector reads up to 128 MiB for
complete-file inspection. Current record bundles may also expand to 128 MiB,
including their record headers. The reader checks the declared size against
the compressed input and verifies the actual output length while decompressing.
Larger input files use the bounded inspection paths described below.

For a macOS .app selected through the native picker, Inspector inventories every
file and symbolic link. The total includes launchers, icons, signature files,
hidden files and other unindexed resources. Details shows the complete inventory;
the source browser and source hash checks continue to use the indexed modules.
Run `python3 tests/test_inspector_inventory.py RUNTIME` to exercise the native
walker's hidden-file, nested-file and symbolic-link behavior.

Window geometry, topmost preference, selected input path, source selection, and
wrapping persist per user. The app's menu includes Quit and Start at login.

## Open With

Choose **Add to Open With…** from the inspector's menu, or run:

```sh
./build/linux/inspector --register
```

- Linux writes `$XDG_DATA_HOME/applications/com.thingcontrol.inspector.desktop`
  (normally `~/.local/share/applications`) and updates the desktop MIME cache.
  No executable defaults are replaced. Registration points to this app's current
  path; register again after moving it.
- Windows writes per-user Explorer context-menu and application-registration keys
  under `HKCU\Software\Classes`. The action is **Inspect with Inspector**; Windows
  11 may place it under **Show more options**. No elevation is needed.
- macOS declares executable/app document types with the Viewer role and Alternate
  rank. Finder supplies selected paths through the native application delegate.
  Put the `.app` in Applications; the menu can refresh LaunchServices registration.

## Native dependencies and validation

Linux uses GTK 3 and WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` on Ubuntu/Debian), not the
Wyze Qt host. macOS uses WKWebView; Windows uses the installed WebView2 runtime and
the packaged loader DLL. Native calls remain in readable adapters.

```sh
node tests/test_inspector.cjs
/usr/bin/python3 tests/test_inspector_gui.py
python3 tests/test_modules.py
```

Set `NICOTINE_PLAYWRIGHT` to the path of an installed Playwright module to include
the optional Chromium UI checks; those checks use `/usr/bin/google-chrome`.
Linux native behavior is tested. Windows/macOS native UI and integration still
need validation on those systems.


## File-type viewers

Inspector now opens ordinary files as well as Nicotine applications. Each file
has a complete-file SHA-256, byte count, detected type, and raw-content view.
A computed hash without a reference hash is explicitly not called verified.
The same viewers handle files within Nicotine bundles and archive entries.
Back returns to the enclosing archive; nested inspection is limited to eight
levels. Opening a different disk file resets that history.

| Formats | Current capabilities |
| --- | --- |
| PNG, JPEG, GIF, BMP, ICO, WebP, TIFF, SVG, AVIF, HEIC | Image preview where supported by the web engine; dimensions and selected header metadata. JPEG/TIFF/PNG/WebP EXIF includes camera/lens, orientation, capture times, exposure, serial numbers and GPS when present. PNG text, density, animation/chunk summaries, JPEG comments/JFIF and XMP packets are shown; ICC profiles are identified. MakerNotes, HEIF item metadata, compressed PNG text, and ICC internals are not decoded. SVG remains an image, never an embedded document. |
| WAV, MP3 with ID3, FLAC, Ogg/Opus, MP4/M4A/M4V, WebM/Matroska, MOV, AVI | Native web-engine playback controls, duration/video dimensions when decoded, WAV format/channel/sample-rate information, MP3 ID3 version. Codec support depends on the OS web engine; no codec libraries are bundled. |
| JSON | Validation and an expandable tree with bounded, lazy rendering. |
| CSV, TSV | Quoted/multiline fields and table preview; first 1,001 records, up to 200 columns and 16 KiB per cell. |
| XML, HTML, YAML, Markdown, source, logs, config, plain text | Inert text preview; XML well-formedness/root and text statistics. UTF-16 BOMs are supported; invalid Unicode in recognized text gets an explicitly labeled Windows-1252 fallback. No HTML execution, Markdown embedding, or YAML object construction. |
| ZIP (including EPUB, Office Open XML and other ZIP-based containers) | Directory, compressed/expanded sizes, in-memory entry previews, stored/Deflate decoding and CRC-32 checks. Large ZIPs read their directory and selected entries by range. Trailing bytes are reported. Directories are capped at 32 MiB; the classic ZIP count is supported up to 65,534 entries. ZIP64, encryption and multi-volume ZIP are unsupported. Legacy names use Windows-1252 rather than a full historical code-page detector. Office spreadsheets are archive/XML inspection, not spreadsheet rendering. |
| TAR, gzip | USTAR regular-file browsing and bounded gzip expansion. Symlinks are not followed; extended-name TAR records are not interpreted. |
| Windows PE, DOS MZ/NE/LE/LX, ELF, Mach-O, WebAssembly | Architecture/header information; PE/ELF section tables. No execution, import/export analysis or signature verification. |
| PDF | Version and raw metadata/active-content marker scan of the first 4 MiB. Visible page objects are an estimate; compressed objects are not decoded. No page renderer or PDF script execution. |
| SQLite | Page size, page count, schema/user version, encoding and application ID from the header. No table/query interface and no WAL/journal recovery yet. |
| TTF, OTF, WOFF, WOFF2 | Font-directory metadata and a sample rendered through FontFace when supported. No glyph-coverage or variable-axis explorer yet. |
| PEM, DER, CRT, CER, CSR | X.509 subject, issuer, validity fields, serial and signature algorithm OID; PEM block labels; certificate requests show subject and algorithm OIDs. No chain/signature/revocation/trust verification. Multiple PEM certificates currently show the first certificate's details. |
| RTF, iCalendar, vCard | RTF source; basic calendar/contact fields. Embedded objects, attachments and links are not activated. |
| 7z, RAR, bzip2, XZ, Zstandard, OLE, PSD, DEX, binary plist, HDF5, Parquet, Arrow, Unix compress, Zoo, DVI, Git index | Signature identification and raw bytes; specialized decoding is not implemented. |
| ar / Debian packages | GNU/BSD member names and sizes, bounded member previews; large packages read headers and selected members by range. No installation or script execution. |
| ISO 9660 | Volume metadata and directory navigation, bounded member reads even for multi-gigabyte images. Basic ISO names only; Rock Ridge/Joliet, symbolic links and multi-extent files are not decoded. |
| Unknown binary | Bounded hex/ASCII view and printable strings. |
| STL (ASCII and binary) | Rotatable shaded model, keyboard rotation, zoom and wireframe; triangle count, XYZ bounds/dimensions, surface area and degenerate facets. Measurements use every triangle; previews sample at most 12,000. STL has no units. No manifoldness, watertightness, color or printability validation. |
| G-code | Passive top-down deposited paths with a Z-height selector, command counts and declared slicer metadata. G0/G1 and XY I/J arcs, G20/G21, G90/G91, M82/M83 and G92 are interpreted. No printer communication or machine simulation. Unsupported arcs are omitted with a warning. |
| OpenSCAD | Readable source, module/function outline and literal include/use/import/surface references. No evaluation, dependency loading or solid rendering. |
| 3MF | Content-based ZIP package recognition, counts, embedded slicer thumbnail, main model metadata, and browsing every member through the normal viewers. Model XML shows units, object/vertex/triangle/component/build-item counts and metadata. No assembly/transform/material rendering or 3MF conformance validation. |
| FlashForge GX / FlashPrint FPP | Validated embedded thumbnails; GX exposes its original G-code to the toolpath viewer. FPP shows the observed FlashPrint45 header and thumbnail layout only; proprietary object records remain raw. |
| SketchUp SKP | Binary signature/version recognition; geometry decoding is not implemented. |

Files through 128 MiB are read completely and receive a full-file SHA-256.
Larger files use bounded reads: ZIP/ar directories and ISO volumes can still be
browsed; other formats receive a first-64-KiB preview. The UI explicitly says
**partial inspection / full-file hash not computed**. Large executables are not
offered for launch from this partial view. Every range is limited to 32 MiB;
archive expansion is also limited to 32 MiB per entry and checked while streaming.
Hex previews stop at 64 KiB; ordinary text previews stop at 512 KiB. These limits
do not imply a complete parser or security verdict.

Recognizable content takes precedence over the filename. A JPEG named `.heic`,
a PDF named `.mp4`, or a ZIP named `.jpg` uses its content decoder and shows a
filename warning. Known container extensions (such as DOCX for ZIP) are accepted.
Unknown bytes remain raw; Inspector does not guess an unsupported decoder or
rename the file. Weak/ambiguous signatures and every possible extension cannot
be classified reliably.

Native range requests read only the current selected path with a selection ID,
integer/range checks, and a file-size recheck. A new selection invalidates old
IDs. The same browser parsers serve GTK/WebKit, WKWebView and WebView2; browser
file input uses `Blob.slice`. Inspection never writes or extracts inspected files.
Metadata, including GPS and serial numbers, stays local and is inserted as text.
Unrenderable images retain their metadata view.

If the browser cannot render a recognized image, Inspector 0.1.5 asks the native
adapter for a preview: Linux calls installed `libheif.so.1` directly for HEIF/AVIF,
macOS uses ImageIO, and Windows uses Windows Imaging Component and its installed
codecs. Native previews stay in memory; no converter executable, temporary image,
or additional runtime code is used. The original inspected bytes, metadata and
hash remain unchanged. Windows codec availability depends on the installation;
Linux needs libheif and an AV1/HEVC decoder plugin for the requested format.
Fallbacks show the primary/first image, not animation; full color-management and
orientation parity between native decoders remains unverified.

Fallback inputs are capped at 32 MiB and decoded images at 8 megapixels. Missing
codecs, malformed inputs and larger images produce a specific error while
preserving metadata/raw inspection. The shared UI ignores late replies after
switching files and attempts the native fallback only once per selection.
Native decoder sources live in `adapter/image-{linux,mac,win}.js` and are shipped
with their platform packages. Linux ABI tests decoded the reported mislabeled
AVIF as 508 × 182, verified an exact pixel-preserving bridge round trip, and
rejected malformed inputs. A generated 16 × 16 AVIF also passed. Native macOS
and Windows decoding and the browser fallback display path are not yet verified
in this environment. The optional browser regression test forces a failed image
load and checks the fallback preview without changing the original file hash.


The TIFF/EXIF parser bounds directories, nesting, tag counts and field lengths,
rejects cycles and invalid offsets, and supports both byte orders. Invalid EXIF
produces a metadata warning while preserving image preview. PNG chunk CRCs are
not verified. Format references: [CIPA EXIF standards](https://www.cipa.jp/e/std/std-sec.html)
and [W3C PNG specification](https://www.w3.org/TR/png-3/).

### Adding a viewer

Add a lower-case `.js` file under `apps/inspector/viewers/`. It registers an object
with `registerInspectorViewer({id, priority, detect, inspect, render})`.
`detect(file, helpers)` recognizes bytes/name; `inspect` returns type, facts, and
optional media type/parsed data; `render` optionally builds DOM and may return a
cleanup function. Use textContent for untrusted values. Cleanup releases media,
fonts and blob URLs when changing files. Archive viewers call `helpers.openChild`
to inspect an in-memory entry through the same viewer system.

No central viewer list is edited. The manifest's `./viewers/*.js` asset pattern
includes new viewers on packaging, and `viewer-sources.js` discovers trusted
viewer source in the Inspector's own bundle or source directory. It never loads
viewer code from inspected files. Packaging now supports asset glob patterns;
original paths and readable source remain in the bundle directory.

All rendering and format detection are shared across Linux, macOS and Windows.
The browser CSP permits local image/media/font data while blocking network,
frames, plugins and external scripts. PDF and HTML inputs are never attached as
active documents. Open With registration advertises general files on macOS and
additional concrete MIME types on Linux; Windows already provides an all-files
Inspect action. Existing registration must be refreshed manually from the menu.

Additional checks:

```sh
node tests/test_inspector_formats.cjs
build/linux/nicotine-dev apps/inspector/app.js --self-test
./build/linux/inspector --self-test
```

`--self-test` checks trusted document/viewer discovery without opening a window.
Browser tests cover standalone structured files and nested gzip navigation as
well as existing bundle/image inspection. Native Windows/macOS execution remains
untested on this Linux development machine.

Format 5 expands the entire record sequence once, then scans file metadata without
executing its bootstrap. Inspector shows compressed and expanded archive sizes,
expanded metadata bytes, and each file's original size and hash. Per-file stored
size reads **Shared archive**, since the common compression stream cannot be
assigned an exact contribution for each file. Bootstrap and manifest source are
browsable too. Older formats retain per-file size and compression information.
Runtime license
assets are shown beneath `@runtime/licenses/`, including when inspecting a bare
engine. Their bytes are included in the engine size, not added to the app payload.
Decompression uses the WebView's `DecompressionStream('deflate')` with a bounded
output size; it never runs the inspected JavaScript.


### Downloads and neighboring-file audit (September 29, 2026)

The read-only parser audit covered 14,252 regular files in Downloads and 4,842
files in Documents, Pictures, Desktop and build outputs. Personal filenames,
metadata and contents are not checked into the repository. Large inputs were
inspected by range, not read or hashed in full. Archive listings were inspected;
this does not claim every compressed member or media codec was decoded.

Corpus fixes include Python scripts incorrectly classified as ZIP launchers,
legacy DOS headers incorrectly treated as invalid PE, large ZIP/ar/ISO inputs,
ZIP trailing bytes, and valid classic ZIP directories above 10,000 entries.
After targeted rechecks, one Downloads ZIP still has no readable central
directory; Python's independent ZIP reader also rejects it. Historical or
proprietary binaries still get identification where known and raw-byte previews.
PDF remains metadata-only, and XZ/7z/RAR and several legacy formats remain
identification-only. See the format table for exact coverage.

Independent Pillow comparisons matched 380 image dimensions and 138 camera
make/model fields in downloaded images, with no EXIF parse warnings in that set.
Synthetic tests cover endian variants, GPS, exposure, malformed offsets/cycles,
mislabeled formats, UTF-16, sparse large archives and range limits. Linux native
range reads were tested beyond 4 GiB. Chrome and GTK/WebKit GUI tests could not
start under this session's socket restrictions; native macOS/Windows GUI and
range I/O remain untested. All three platform packages plus universal are rebuilt
from the shared source, using existing engines.

```sh
node tests/test_inspector_metadata.cjs
node tests/test_inspector_ranges.cjs
node tests/test_inspector_formats.cjs
node tools/audit_inspector.cjs --report /tmp/inspector-audit.json ~/Downloads
```

The corpus audit reads regular files recursively without following symlinks. It
logs aggregate format/error counts. Optional reports contain local paths and
should be kept outside the repository. It tests parsers in Node, not GUI playback,
image rendering or browser-only XML validation. It never executes inspected code.

### Dropbox printing-file audit (September 29, 2026)

Inspector 0.1.6 adds shared JavaScript viewers for the printing files found in
Dropbox. The read-only audit covered 403 regular files: all 129 STL models,
37 OpenSCAD sources, three 3MF packages, four FlashPrint projects, one GX and one
standalone G-code toolpath were recognized without parser errors. The SketchUp
file is identified correctly as binary rather than UTF-16 text. Remaining
unrecognized binaries are Git internals; no filenames or private file contents
are stored in the repository.

An independent Python reader matched triangle counts, minimum/maximum XYZ and
surface area for all 129 STL files. Forty-nine embedded members were opened and
parsed, including thumbnails, G-code, 3MF model XML and settings, without errors.
That nested audit used Node's zlib for Deflate expansion while retaining
Inspector's member bounds and CRC checks. It does not establish WebView codec
availability or XML conformance. Synthetic fixtures test malformed/truncated
meshes, finite coordinates, misleading names, absolute/relative movement,
extrusion resets, arcs, homing interruptions, embedded file bounds and canvas
control handlers. Optional browser tests exercise actual canvas rotation and
Z-height selection; native WebView rendering remains unverified on all OSs in
this sandbox.

STL parsing accepts up to 2.5 million triangles and the ordinary 128 MiB file
limit; ASCII facets use the customary line-oriented representation. Rendering
samples large meshes to at most 12,000 faces and can show gaps from omitted
faces. Surface measurements include every facet and do not certify that a solid
is closed. STL facet normals and nonstandard color attributes are not used.
G-code parsing is capped at 32 MiB/one million nonempty lines, and the preview
retains at most 200,000 deposited segments. Unknown starting coordinates produce
no path until known; travel/retractions are not drawn. Z heights are not asserted
to be slicer layers, particularly for helical moves. Radius-form/non-XY/absolute-
center arcs, tool offsets, volumetric extrusion and machine-specific transforms
are not simulated. Slicer time/material figures are reported values, not new
estimates. FPP/GX layouts outside those observed are rejected when bounds or
header assumptions fail. 3MF metadata scans are descriptive; the WebView also
checks XML well-formedness. External XML entities are rejected.

These features add no runtime code, bundled CAD library, external converter,
network request or printer access. The same viewers ship on Linux, macOS,
Windows and universal. References: [STL binary structure](https://www.loc.gov/preservation/digital/formats/fdd/fdd000505.shtml),
[3MF core specification](https://github.com/3MFConsortium/spec_core/blob/master/3MF%20Core%20Specification.md),
and [Marlin coordinate modes](https://marlinfw.org/docs/gcode/G090.html).

```sh
node tests/test_inspector_printing.cjs
node tools/audit_inspector.cjs --report /tmp/inspector-dropbox.json ~/Dropbox
```

Validated Inspector version: **0.1.7**. Runtime-free payload SHA-256 values for this build:

| Target | SHA-256 of inspector.nic |
| --- | --- |
| lin | `28937c425ff5a4bf86640dec22f55067c7e3c72d9f547b68a4e8efbbc7db6b86` |
| mac | `9024d9640873459d7bb329af6b24464e9047a9fc2384919c2a860d8bca15f308` |
| win | `ae493c5e19e577d311199ade8721190372598adedb57f79aa472415435b670a2` |
| universal | `42b949b0aea0e85b6b5960fac58f804c0dde57501c8fe00cd7da61feb91df8c6` |

Executable hashes are recorded alongside each build in `SHA256SUMS`. These checks
verify the tested payload identity and consistency, not a publisher signature.


The summary shows the total physical source-line count beside Expanded archive,
with the number above the label Lines, matching the other size statistics. It counts bundled application/framework JavaScript, HTML, CSS and
other recognized source extensions, including comments and blank lines, while
excluding runtime files, documentation, images and JSON data. A final newline
does not add an extra line. This is a source-size indicator, not a count of
executable statements. The shared Nicotine UI provides the same presentation on
Linux, macOS and Windows; this revision was built on Linux, with native
macOS/Windows execution deferred.

## File-manager integration

Inspector checks its integrations on each normal launch. Existing entries are
repaired to point to the current executable and entry source; missing entries
remain opt-in. The menu always shows **Open With** and **Inspect with Inspector**
with their installed state. Checking installs; unchecking removes that integration.
No inspected filename is retained in the registered command. `--register` enables
Open With explicitly.

Linux removes Inspector's executable MIME registrations and its own executable
MIME defaults while preserving other handlers. Open With uses the per-user desktop
entry. The context action is in Nautilus/Nemo's **Scripts** submenu and Dolphin's
service menu; other file managers are not covered. Files live beneath
`$XDG_DATA_HOME` (normally `~/.local/share`). Disabling Open With preserves the
ordinary Inspector app launcher.

Windows uses only `HKCU\Software\Classes`: the `Applications\inspector-app.exe`
Open With entry and `*\shell\NicotineInspect` context action. It removes its own
legacy `.run` class default, never another application's default. Windows 11 may
place the action under **Show more options**. Protected user-selected defaults are
controlled by Windows Settings, not rewritten by Inspector.

macOS uses a removable viewer at `~/Applications/Inspector Viewer.app`
and a Finder Quick Action at `~/Library/Services/Inspect with Inspector.workflow`.
The viewer registers as an alternate, not a default; no `.run` extension is claimed.
The old Inspector bundle document registration is migrated when discovered.
Finder may require enabling the Quick Action in System Settings → Extensions.
Old Inspector app copies can be rediscovered by LaunchServices; remove obsolete
copies if Finder continues to offer them.

Linux registration, toggles and stale-entry repair are tested, including a fresh
isolated user profile. Windows and Finder integrations require native validation;
producing their source or a cross-built executable is not that validation.

## Payload breakdown

Click **Total** to see the whole inspected app in stored bytes. Its pie uses
the **Bundled files** categories and adds the engine as stored on disk, along
with packaging and other resources. For an app opened inside a container,
Total measures the inner app. The container's own size remains separately
visible. Source-only bundles have no engine slice.

**Bundled files** and its bar segment chart the stored archive. Format 5 uses
one compressed stream. Its total is exact, and Inspector estimates each
category's share in proportion to its expanded size. Earlier formats have
individual stored file sizes. **Expanded archive** shows exact expanded file
and record-header sizes. Shared ranges are counted once.

Click a slice or its legend entry to close the chart and filter the file
directory to that category. The file filter is an editable dropdown. Enter
a path fragment for text search or select a category from the menu, which
shows the colors and percentages from **Bundled files**. The Engine slice is
informational. Choose
**All categories** to clear the filter. Some slices, such as packaging overhead,
may have no browsable files. Click outside, press Escape, or choose Close to
dismiss the chart without changing the filter. Legends include sizes and
percentages, and the chart exposes byte counts to assistive technology.

The Details pane dismisses on an outside pointer press or Escape; clicks inside
it keep it open. Its Details toggle remains a toggle. This uses the shared
`js/nicotine/dismiss.js` helper, not an Inspector-only outside-click handler.

## Markdown preview

`.md`, `.markdown` and `.mdown` render headings, lists, task lists, tables, links,
quotes and code blocks using the bundled unminified Marked parser (MIT). The
Inspector creates DOM nodes from lexer tokens; inspected HTML is shown as literal
text and images are placeholders, so rendering performs no external requests.
HTTP/HTTPS links open the system browser only on click; relative links select
files already present in the inspected tree. Other URI schemes are inactive.
Raw content remains available. Formatted input is limited to 512 KiB, with
20,000-token and 64-level display bounds. This shared JavaScript viewer serves
Linux, macOS and Windows.

## iOS adapter

Inspector 0.1.84 adds an iPhone/iPad adapter using the public system document
picker for files and folders. Inspector retains the selected security-scoped
URL only while needed, coordinates native reads with file providers, and saves
an iOS minimal bookmark under its private Application Support directory so the
selection can reopen after relaunch. A revoked or unavailable selection prompts
the user to choose again. Native image decoding reuses Apple ImageIO.

Desktop executable launch, Finder/Explorer integration, Always on top and Start
at login are unavailable on iOS and hidden from the interface. Document content
continues through the existing bounded readers and viewers; selected source is
never executed. File sharing exposes only Inspector's Documents folder in Files.

Apple documents directory access and bookmark persistence in
[Providing access to directories](https://developer.apple.com/documentation/uikit/providing-access-to-directories).
The macOS `NSURLBookmarkCreationWithSecurityScope` option is unavailable on iOS;
the adapter uses the documented minimal bookmark instead.

The maintained native check is
`python3 tests/test_ios_ui.py --only testInspectorDocumentAccess` after a simulator
build. It selects a fixture through Files and checks restoration after relaunch.
Native file selection and bookmark restoration after relaunch passed on the
iPhone simulator (validation-b1804456.xcresult, Inspector test). Physical devices,
external/cloud file providers, native image-decoding fallback, iPad layout and
VoiceOver have not yet been validated.

## Android development adapter

The existing offline WebView and shared inspection logic are reused. App-owned
`adapter/java/org/nicotine/inspector/Picker.java` launches Android's document
picker through a Fragment, without changing the platform host. User-selected
documents are copied on a worker into private `files/nicotine/inspector/imported`
storage, limited to 128 MiB; a successful import replaces previous imports. The
source document is never modified. Selection persists in `inspection.json`.
No broad storage permission is requested. Imported content is never executed.
Desktop integration, macOS directory bundles, and native fallback image decoding
are unavailable; ordinary WebView-supported previews remain available.

Run `python3 tools/test_inspector_android.py` for a synthetic document selection
and rendering test on a connected development device. Raw evidence stays in
`.cache/build/inspector-android-test`. Other supported native platforms require
their own validation; their implementation files are preserved.

Inspector can also read older downloads with `Contents/Resources/nicotine.nic`,
a separate `Contents/MacOS/nicotine` engine, or an engine named by the entry
component's `executable` metadata. Runtime links are not followed. Missing engines and engines
above the 128 MiB limit have separate diagnostics. Regression check:
`node tests/test_inspector_folders.cjs` (optionally pass a real `.app` path).
