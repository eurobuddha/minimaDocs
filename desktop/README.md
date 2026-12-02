# minimaDocs for Mac

[Download the signed, notarized Mac preview](https://github.com/eurobuddha/minimaDocs/releases/tag/mac-v0.1.6).

The current Mac version is **0.1.6**, for **Apple Silicon and macOS 13 or newer**.
It uses the approved minimaDocs workspace, Manrope, and the same offline editors
and encrypted Maxima document protocol as Android.

## Use it

Open `minimaDocs-0.1.6-mac-arm64.dmg` and drag minimaDocs into Applications.
Java and the editor engines are bundled; no separate runtime or Office account
is needed. Create a document, spreadsheet or layered image from Files, or choose
Import. Each editor opens in its own window.

- Word and Excel files remain editable DOCX/XLSX files. Export also offers PDF;
  images open in PhotoCraft and save as editable `.pcraft` projects; Export adds PNG, PSD and OpenRaster.
- **Command-S** saves, **Command-O** imports, **Command-N** creates a document,
  and **Command-Shift-H** returns to Files. Autosave checks every 30 seconds
  after two seconds without edits. Closing or quitting asks about unsaved work.
- **Share** creates a QR/link invitation or shares with a previously paired
  recipient. **People** has your own QR code. **Open invitation** accepts pasted
  invitations and QR image files. New recipients exchange keys using an invitation
  before a bare Maxima address can be used.
- **Share → Access & updates** shows who has access, allows the owner or an
  administrator to change/remove permitted roles, and shows queued updates.
- Saved snapshots travel through the app's embedded lightweight Maxima node.
  Keep minimaDocs open for delivery. Concurrent remote versions remain separate;
  choose one to review, then use Save a copy to edit independently.

### Updates

Since 0.1.5 the app checks its store feed,
`https://eurobuddha.com/pandaapps/minimadocs-desktop.json`, 8 seconds after launch and every
6 hours (`main/updater.cjs`, ported from minimaCore Desktop). The version pill next to the
breadcrumb shows the running version; when the feed lists a newer build, an **Update x.y.z**
pill appears beside it and opens **Settings → Updates**. **Download** saves the DMG to
Downloads only if its SHA-256 and size match the feed, then reveals it in Finder. Quit
minimaDocs and drag the new copy into Applications. Every hop must be https to a pinned host (the feed from eurobuddha.com; the DMG from github.com and
GitHub's release-asset hosts), redirects included. A row is only offered when its file is exactly
`https://github.com/eurobuddha/minimaDocs/releases/download/mac-v<ver>/minimaDocs-<ver>-mac-arm64.dmg`
with a SHA-256 and a size; a failed background check is never
shown as an error dialog. Installs older than 0.1.5 have no updater and need one manual install.

Publishing: after `gh release create mac-v<ver>` with the signed DMG attached, run
`scripts/publish-update-feed.sh <ver> "<notes>"`. It downloads the DMG from the release,
refuses it unless `scripts/verify-mac.sh <dmg>` passes (Developer ID, notarized, stapled, Gatekeeper),
hashes it, uploads the `mac-arm64` row atomically and checks the live feed matches.

The Mac workspace lives in `~/Library/Application Support/minimaDocs`. Its
database, files and identity keys are encrypted; macOS Keychain protects the
workspace key. Export important documents before moving to another Mac. Copying
the workspace directory alone is not a supported migration procedure.

### First-version limits

Version 0.1.2 includes desktop Parlons integration and connects to standalone Parlons Desktop 1.5.109 and
the included account in minimaCore 0.17.33 (Parlons Node 0.2.122).
In the host, open Settings → Connected apps → Connect minimaDocs, then paste the
short-lived link into minimaDocs People → Connect Parlons. Each account stays
separate. Host revocation withdraws companion access; removing a contact does
not revoke existing document permissions.

The shared hosts, restart/revocation, exact DOCX/XLSX delivery, permission checks
and real account-panel UI have passed integration tests. All three local Mac
builds are signed, notarized and stapled; their apps and DMGs pass Gatekeeper.
See [PARLONS-HANDOFF.txt](PARLONS-HANDOFF.txt) for artifacts and verification.
The releases are distributed through GitHub and the shared PandaApps catalogue.

- Apple Silicon only; an Intel installer has not been built or tested.
- Sharing sends saved document snapshots, rather than simultaneous cursor/typing
  sessions. The file limit is 16 MiB. Delivery requires reachable Maxima relays.
- Invitations expire after 15 minutes. Unlike Android, this initial Mac UI does
  not yet ask for owner approval when somebody accepts an expired invitation;
  create a fresh invitation instead.
- No camera QR scanner or notebook import/migration is included yet. Updates download in-app but are never installed silently (see Updates).

## Build

Use an Apple Silicon Mac with Node/npm, a JDK with `jlink` and `jmods`, and
ImageMagick (`magick`). Prepare the pinned offline editors using the repository's
[Android build instructions](../README.md#build-android); Mac packages those exact
generated assets. It does not download an editor at runtime.

From the repository root:

```sh
cd android
./gradlew -p ../desktop/backend test packageInput
cd ../desktop
npm ci
npm run prepare:mac
npm test
npm run test:ui
npm start
```

`JPACKAGE_JDK` can select the JDK used to create the bundled runtime. Set the
Gradle Java home separately if the system Java version is incompatible with
Gradle. Development was verified with the bundled runtime built from JDK 26.0.1.

The Office compatibility UI test also needs `android/build/fixtures/compatibility.docx`
and `compatibility.xlsx`, generated by
`node scripts/create-office-fixtures.cjs /path/to/office-engine` from the repository
root after preparing the editors. This helper also requires Python 3.

### Signed installer

The Mac packaging and notarization scripts reuse PandaGet Desktop's Developer ID
workflow. With the developer certificate installed and Apple credentials stored
in the `minimadesk` Keychain profile:

```sh
npm run dist:mac:signed
```

This signs and notarizes the app and DMG, staples their tickets, then checks the
Developer ID signature, hardened runtime and Gatekeeper assessment. The result
is `dist/minimaDocs-0.1.6-mac-arm64.dmg`. The version source is `package.json`;
the backend jar reads that same version. Signing credentials are not in the repo.
An `afterPack` hook uses electron-builder's selected certificate to sign both Mac
SQLite libraries inside the packaged JDBC JAR before the outer app is signed.
The original dependency archive remains unchanged.

## Architecture and verification

- Electron's main process owns native dialogs, window lifecycle and Keychain access.
  Sandboxed renderer windows have scoped bridges and bundled HTTPS asset routes.
  Workspace and editor origins are separate; document renderers cannot call the
  workspace's pairing and sharing operations.
- A bundled Java backend communicates over framed private stdin/stdout pipes.
  There is no local HTTP bridge. It reuses Android `DocumentStore`, `RichDocument`,
  `NoteStore`, `Pairing`, `Post` and `Node`, with the existing Windows SQLite and
  file adapters. Mac Keychain protection replaces Windows DPAPI.
- Backend tests include the portable Android suite plus Mac encryption, failed
  saves, stale sessions, concurrent versions and duplicate-editor checks.
- Electron UI tests exercise real editors, DOCX save/reopen, save-on-quit, duplicate
  opens, DOCX tables/header/footer preservation, XLSX formulas/results/frozen panes/
  filters, layered image projects, PDF and PNG export.
- `./gradlew -p ../desktop/backend transportProbe` from `android/` exercises two
  live Maxima nodes exchanging authenticated encrypted messages in both directions.
  That probe is not a complete Mac-to-Android attachment delivery test.
- `node --test tests/live-sharing.test.cjs` from `desktop/` checks two disposable
  Mac backends over live relays: QR invitation acceptance, exact DOCX delivery,
  returned edits and enforcement of a remote Can view permission change. It uses
  only the repository's synthetic Office fixture, never personal documents.

Development UI tests use isolated fixture directories and an offline synthetic
key. Packaged builds ignore that test environment switch and always use Keychain.

After packaging, `node --test tests/packaged-ui.test.cjs` opens the real signed app
and checks Keychain storage and all three bundled editors. This opt-in test uses
the normal Mac workspace and opens disposable unsaved drafts. It never saves or
shares a document. Quit an existing minimaDocs instance before running it.

Real desktop-host integration checks are available with `npm run test:parlons-hosts`.
First build the sibling maxima fixture using `./gradlew -PskipAndroid=true
:desktop:docsFixtureClasspath`; prepare the backend, runtime and synthetic Office
fixtures as above. Tests use disposable profiles under `desktop/build/`, real
host adapters and encrypted loopback invitation transport. The DOCX/XLSX transfer
case uses the existing public Maxima relays with synthetic documents only.


Image Studio 0.1.2
------------------
The image workspace now exposes layers, blend modes, opacity, selections, masks,
retouching, brushes and text in a dark desktop layout. Adjust/Effects open a
preview with Filtr's 15 effects, 14 presets, global colour grade and finishing
passes. Apply creates a full-resolution image layer and hides the source;
Undo restores it. The result is a raster layer, not a Photoshop smart object.
Masks are editable alpha PNGs in layer.params.minimaMask; the original image
pixels stay untouched. Masks support selection, hide/reveal painting, inversion,
disabling and removal, with normal undo and layered project save/reopen.
The existing 16 MiB project/sharing limit remains. PSD import/export is not added.

Reuse: tools/filtr/src/engine through statenft-suite/filtrport and the byte-identical
workbench/filtr-engine.js bundle; the control schema is extracted unchanged from
statenft-suite/minidapp/filtr.js. Filtr's MIT license is bundled. miniPaint remains
pinned at a79733eb803fc97084ef0ee4faa96b031e69e1c0. scripts/prepare-image.cjs builds
its engine with scripts/image-entry.js exposing the existing app/actions. The
build-time image-source-loader.cjs enables miniPaint's existing memory history
when IndexedDB is disabled by the offline host; otherwise pixel undo loses data.
No analytics, downloads or remote image services run in the workspace.

After installing image-engine's locked dependencies, build the image assets with
`node scripts/prepare-image.cjs` from the repository root. Full prepare-editors.cjs
also invokes this build. Run `npm run test:image` from desktop for large-image
save/quit recovery and the GPU/mask/retouch/layered-project regressions. Set
MINIMADOCS_IMAGE_TEST_APP to the packaged executable to repeat against a release.

0.1.2 also replaces the recursive base64 regex that overflowed on large images,
pauses autosave after an error until explicit retry, and allows the native approved
save/discard decision to override the embedded browser editor's unload guard.

## PhotoCraft images (Mac 0.1.3, all images since 0.1.4)

New images use the bundled [PhotoCraft 0.8.2](https://github.com/storytold/photocraft/releases/tag/v0.8.2)
Rust/WASM editor. Save keeps an encrypted native `.pcraft` project; Export offers
PhotoCraft, PNG, PSD and OpenRaster. Since Mac 0.1.4, older `.minimadocs-image.json`
projects open in PhotoCraft too: `renderer/legacy-image.js` renders each miniPaint layer
with miniPaint's own renderer in a hidden frame (text, brushes, shapes and filters
included), applies enabled Image Studio masks, and hands PhotoCraft a layered
OpenRaster with each layer's name, visibility, opacity and blend mode. The first save
replaces it with a `.pcraft` file (sharing continues) and first files the untouched
original as a separate “(original miniPaint image)” document. Disabled masks and
blend modes without an OpenRaster equivalent are listed in the status line. Android 0.3.4 adds a photo-first
touch workspace using the same engine and `.pcraft` format. Older APKs cannot
edit `.pcraft` files. Preferences/custom brush presets are session-only.

Before `prepare:mac`, clone PhotoCraft into the sibling `photocraft-engine` folder
at the revision in `photocraft/pin.json`, install Rust 1.95.0 with the
`wasm32-unknown-unknown` target and Trunk 0.21.14, then run
`npm run prepare:photocraft`. The script refuses unrelated checkout changes and
records engine hashes. `PHOTOCRAFT_SOURCE` and `PHOTOCRAFT_TRUNK` can select existing
local tool/source locations. `npm run test:photocraft` tests the real host/engine
round trip. See [PHOTOCRAFT-HANDOFF.txt](PHOTOCRAFT-HANDOFF.txt) for compatibility
and save-boundary details.
