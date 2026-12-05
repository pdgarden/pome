# Linux VM check (step 05)

Functional check of pome on **WebKitGTK**, the main risk of the stack (`EDITOR_SPEC.md` §2, §16). Done by the owner in an Ubuntu 24.04 ARM VM (UTM) on the Mac. **Timings in a VM are indicative only**: real Linux numbers come in step 26. What matters here is whether WebKitGTK is *usable* (typing, IME, scrolling) and which features it has.

Time needed: about 1 h (half of it downloads and builds).

## 1. Create the VM

1. Install UTM (`brew install --cask utm` or from mac.getutm.app).
2. Download **Ubuntu 24.04 Desktop ARM64** (`ubuntu-24.04.x-desktop-arm64.iso`, from ubuntu.com/download/desktop, "ARM 64-bit" build).
3. UTM → *Create a New Virtual Machine* → **Virtualize** → Linux → pick the ISO.
   - Memory 8 GB, 4 CPU cores, disk 40 GB.
   - *Shared Directory*: pick the pome repo folder on the Mac (used in step 3).
   - Display: leave the default (`virtio-gpu-gl-pci`, "GPU Supported" on).
4. Start, install Ubuntu (default options), reboot, log in.
5. In the VM: `sudo apt update && sudo apt upgrade -y`, then install the guest tools for the shared folder: `sudo apt install -y spice-vdagent spice-webdavd`.

## 2. Install the build dependencies

```sh
sudo apt install -y build-essential curl wget file git pkg-config \
  libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev

# Rust (default options)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source ~/.cargo/env

# Node 26 (the version used on the Mac) via nvm
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.bashrc
nvm install 26
```

Record the WebKitGTK version now (needs **≥ 2.40**):

```sh
pkg-config --modversion webkit2gtk-4.1
```

## 3. Get the code and build

The repo has no remote yet. Copy it through the shared folder:

```sh
# UTM's VirtFS share (if UTM uses SPICE WebDAV instead, the share appears in Files → "Other Locations" → "Spice client folder")
sudo mkdir -p /mnt/share
sudo mount -t 9p -o trans=virtio,version=9p2000.L share /mnt/share
git clone /mnt/share ~/pome        # a clone: no node_modules / target from the Mac
cd ~/pome
npm ci
node bench/gen-docs.mjs            # bench/docs/large-200k.md is not in git
npm run tauri build -- --no-bundle # ≈ 10 min the first time; binary: target/release/pome
```

## 4. Run

```sh
POME_DEBUG_PERF=1 ./target/release/pome "$PWD/bench/docs/mixed-2000.md:1000"
```

The perf log is `~/.local/share/dev.pome.app/logs/pome.log` (`tail -f` it in a second terminal).

**Blank or black window?** Quit and retry with, in this order, until it shows:

```sh
WEBKIT_DISABLE_DMABUF_RENDERER=1 POME_DEBUG_PERF=1 ./target/release/pome …
WEBKIT_DISABLE_COMPOSITING_MODE=1 POME_DEBUG_PERF=1 ./target/release/pome …
```

Note which one was needed (common with virtual GPUs; it tells us what to set in packaging, step 28).

## 5. Check list

Note each result in the report below.

1. **WebKitGTK version** (step 2). ≥ 2.40?
2. **Features**: the log line starting with `webview` gives `:has()`, `Custom Highlight API` and `MathML` (true / false).
3. **Typing feel**, `mixed-2000.md` opened at line 1000:
   - type a few sentences at full speed, hold a letter key (auto-repeat), hold Backspace, press Enter several times;
   - does the text follow your fingers? Any visible lag, stutter, dropped characters, or pause when the preview updates?
   - after 100+ keys, the log has `keys n=… · to next paint p50 … · p95 …` lines: copy the last one.
4. **Preview updates**: copy 3–4 `render #…` lines logged while typing (render / ipc / apply times).
5. **Scrolling the preview**: scroll `mixed-2000.md` and `bench/docs/readme/README.md` in the right pane with the trackpad or wheel, slow and fast: smooth, jerky, or blank areas? Do the local images show in the README?
6. **IME**:
   - Dead keys: Settings → Keyboard → add *English (US, intl., with dead keys)*, switch to it (`Super+Space`), type `'` then `e` → `é`, `` ` `` then `a` → `à`, `"` then `u` → `ü`.
   - Japanese: `sudo apt install -y ibus-mozc`, log out / in, Settings → Keyboard → add *Japanese (Mozc)*, switch to it, type `nihongo`, press Space to convert, Enter to commit → `日本語`. Is the candidate window next to the cursor? Any duplicated or lost characters after commit? Does Backspace during composition work?
7. **Startup** (indicative): the first lines of the log for one launch: `main`, `window shown`, `editor first paint`, `preview first paint` (the `+… ms` column).
8. **Large file** (optional): `./target/release/pome "$PWD/bench/docs/large-200k.md"`. On macOS the editor shows in ≈ 0.6 s, then the UI freezes ~10 s while the preview is built (known, fix planned). Just note whether it ends up usable or crashes.

## 6. Report

Paste this, filled, into `dev/notes/MEASUREMENTS.md` (section "Linux VM"), or give it to Claude:

```text
Date:
VM: UTM, Ubuntu 24.04 ARM64, <RAM> / <cores>, Mac model:
WebKitGTK version:
Env var needed (none / DMABUF / COMPOSITING):
Features (webview log line): :has()   · Custom Highlight API   · MathML
Typing feel (lag, stutter, drops):
keys line:
render lines:
Preview scrolling:
README images shown:
Dead keys:
Japanese IME (candidate position, duplicates, backspace):
Startup (main / window shown / editor first paint / preview first paint):
Large file:
Overall: usable / slow but usable / unusable (why):
```

**Verdict guide** (`dev/plan/05-measure.md`): slow in the VM is expected and not a blocker; *clearly unusable* (typing breaks, IME broken, crashes) → the Chromium-runtime escape hatch (§2) becomes planned work for Phase 6, and macOS work continues.
