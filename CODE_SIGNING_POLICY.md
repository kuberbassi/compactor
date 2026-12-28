# Code signing policy

Windows installers are currently **unsigned** (free open-source code signing via SignPath Foundation is deferred until the project reaches broader public visibility) and are verified via SHA-256 checksums (`checksums-sha256.txt`), optional Ed25519 detached signatures (`checksums-sha256.txt.sig`), and GitHub Artifact Attestations.

If SignPath Foundation is approved in the future:
Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Team roles
- **Committers and reviewers:** [@kuberbassi](https://github.com/kuberbassi) (repository owner; MFA enabled on GitHub)
- **Approvers:** [@kuberbassi](https://github.com/kuberbassi)

## Signed vs. upstream binaries
Only first-party Compactor binaries compiled from this repository by GitHub Actions are intended for signing. Third-party/upstream tools (such as FFmpeg or LibreOffice, if detected on the user's system) are not signed with this project's certificate.

## Privacy policy
This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. All file processing (images, PDFs, audio, video, archives) runs locally on the user's device.

## Uninstallation
Windows per-user installs can be removed cleanly via **Windows Settings → Apps → Installed apps → Compactor → Uninstall**. Android builds can be uninstalled via standard Android app settings.

For security reporting, see [SECURITY.md](SECURITY.md).
