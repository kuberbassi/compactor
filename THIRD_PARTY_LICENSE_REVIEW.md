# Third-party license review

The root AGPL-3.0-only license covers Compactor's original source. Dependencies and their assets retain their own licenses. This note records items that need verification before distributing a build; it is not a complete dependency audit or legal conclusion.

- **`rubberband-wasm` 3.3.0** is imported by `src/utils/audioPitchSpeed.ts`. Its package metadata and bundled JavaScript identify the wrapper as `GPLv2`, and its package contains GPL version 2 text. The underlying [Rubber Band Library](https://breakfastquay.com/rubberband/license.html) states GPL version 2 or later, but that statement does not by itself establish the wrapper's version permissions. Confirm the wrapper's terms and compatibility with the application's AGPL-3.0-only license with its rights holder or a qualified adviser before distribution.
- **`essentia.js`** is imported by `src/utils/audioAnalysis.ts`; its package declares AGPL-3.0. Retain its applicable notices and check corresponding-source obligations for the actual distributed version.
- **`heic-to`** and **`soundtouchjs`** declare LGPL licenses; check their package terms, notices and obligations for the distribution method. `jszip` offers an MIT alternative.
- FFmpeg builds, WebAssembly binaries, fonts, and other packaged assets can have their own notices and source obligations. Inspect the exact artifacts and build configurations for each release.

Package metadata is a starting point, not proof of compatibility. Recheck dependencies and bundled artifacts whenever the release changes.
