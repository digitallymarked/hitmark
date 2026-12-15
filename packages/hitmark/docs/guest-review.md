# Guest review on the page

No Hitmark account, companion or shared database is required. Choose **Download feedback** for a private file handoff. In the local demo, **Send feedback** automatically publishes the notes to the owner **and everyone reviewing that session**. Use a trusted machine and a preview without sensitive data.

## Try the local demo

With dependencies installed, run `npm run review` from the repository root. The SDK requires Node.js 18 or newer. Run all remaining commands in this guide from `packages/hitmark` (`cd packages/hitmark` from the root). There, `node bin/review.mjs demo` starts the same demo and `npm run review` invokes the SDK script directly.

Open the printed **Reviewer (shared link)** and **Owner** URLs in separate windows. Use another browser profile to try a second reviewer. Tabs in the same profile and origin can share identity and drafts.

| Listener on `127.0.0.1` | Default port | Override |
| --- | --- | --- |
| Reviewer page | 4998 | `--guest-port` |
| Owner page and private inbox | 4996 | `--owner-port` |
| Upload URL, POST and preflight only | 4995 | `--receiver-port` |

Both pages show the Acme billing demo at `/` with project `acme`, review `billing` and build `demo-1`. The reviewer page obtains a temporary upload capability automatically. Anyone on this machine who can open the owner page can access the inbox. Keep all listeners local. Never proxy, tunnel or expose them or the companion.

### Leave feedback

1. Choose **Add feedback**. On first use of the shared link, enter a name (1–80 characters after trimming) and choose blue (default), violet, teal, green, orange, pink, amber or slate. Typed names are self-reported. Use the identity chip or **Edit name and colour** in Share to change them.
2. Use **C** to click a point or drag an area, **S** to select an element or **T** to suggest visible copy. Paste, drop or attach files of any type. Save your note.
3. Open **Share feedback**. Check the notes, suggestions, filenames and size estimate. **Every attachment starts checked each time you open Share.** Untick **Include** to omit a file from this packet. The meter totals selected file sizes. Leave room for the manifest and ZIP overhead.
4. Choose **Send feedback** or **Download feedback**. Both keep your draft. A download saves `<reviewId>-<first eight submission ID characters>.hitmark` locally. Give it to the owner over a private channel. Anyone with the file can read its contents.

Unsent drafts stay in the browser. Review takes no automatic screenshots. A saved draft can contain private text and files even after you exclude them from a send. Changing identities in the same browser does not separate or erase those drafts.

### What gets shared

| Action | Who sees what in the demo |
| --- | --- |
| Send feedback | The owner gets the packet. Other local reviewers automatically see sent notes, author names, colours, initials, locations, viewport, text suggestions, attachment counts and resolution state. Only the owner gets attachment names and bytes through the demo. |
| React to a published note | Clicking an emoji immediately sends an add or remove action without drafts. Reviewers see counts per emoji and whether they reacted. Only the owner sees reactor names in the chip tooltip. A failed send rolls back the toggle. |
| Resolve or reopen | The owner saves the change locally and publishes it to the session. Resolution hides the published pin. It does not erase the sent note, remove it from review state or delete a reviewer's editable draft. |
| Download or import a file | Neither action publishes its notes to other reviewers. Importing the same packet again does not duplicate it. |

The guest state uses a per-session alias for each author. It omits private reviewer IDs, devices, link tokens and lists of reactors. The viewer ID used to mark your own reactions is self-reported. Counts reflect distinct reactors per note and emoji, with the latest timestamp winning. Use **+** for quick reactions or **More…** for the searchable picker. ✅ is a reaction. Only **Resolve** closes a note.

### Personal links and QR codes

The demo creates no personal links by default. In Owner, open **… → Reviewers & links**, enter a name, choose a colour and select **Add personal link**. Use **Copy link** or **Show QR** privately. For manual testing, `npm run review -- --demo-links "Dana R.:blue,Sam K.:teal"` creates links and prints them to the terminal. Keep that output out of logs and source control.

Anyone holding a personal link can post as that reviewer. Opening it verifies the token, removes the fragment from the address bar and remembers the identity and token in local storage. Editing the name or colour keeps the same ID. The owner groups devices by reviewer ID, so identical typed names alone do not merge. Device labels distinguish broad browser and device categories and can undercount devices.

- **Continue on phone** offers a QR code or **Copy link instead**. A personal link carries the original signed identity. A typed handoff carries an unsigned ID, name and colour. Neither transfers drafts. **Scanning a loopback URL on a phone points to the phone itself.** It cannot reach the demo on your computer. Use a separate profile on the same machine to test handoff. Long links may require copying.
- **Revoke** blocks future verification and sends using that personal link, including from already-open pages. It does not recall accepted packets, prevent file downloads or disable the shared link. Opening an invalid link prompts for a typed name. A remembered identity can still appear after revocation or restart. Choose **Not you?** to switch to a typed identity.
- Personal links expire with the upload window. Stopping the demo discards the signing key. Files contain attribution without the signing token, so importing a file cannot prove the identity of its author.

## Review as owner

Leave the owner page open. The demo checks the receipt index on load, on focus or return to visibility and every 10 seconds while visible. It fetches unseen packets. Reviewer pages refresh published notes on the same schedule. New notes appear as coloured pins with an arrival message. Reaction-only updates are quiet. For files, drop a `.hitmark` anywhere or use **… → Open feedback file…**. Files still work if the inbox is offline.

- Open a pin with a click or **Tab** and **Enter**. Use **J/K** or the arrows in the popover to step through placed notes. **Esc** closes it. **H** hides or shows pins and remembers the setting across reloads.
- **Copy for agent** writes one note, reviewer name, review and build, route, viewport, location, suggestion and attachment names as plain text. It omits file contents and sends nothing to an agent. Inspect reviewer text before pasting it. Clipboard writes need browser permission and a secure context such as loopback or HTTPS. If blocked, select and copy the note text manually.
- **Resolve** hides the pin. Use **Undo** or enable **Show resolved** and choose **Reopen** on a grey check pin. Open the note count to filter reviewers or inspect unplaced notes. Imported text suggestions never modify the page.
- The owner keeps the original on a submission or note conflict and reports it. New notes in a later submission can still arrive. The shared reviewer view uses the latest sent version by timestamp. To avoid a discrepancy, add a new note for a correction.

### When a pin cannot be placed

Use matching project, review and build IDs. Files for another project or review are rejected. **Different build** lists older or alternate builds without replay. **Other pages** links to the recorded pathname. Queries and fragments do not travel. Hash routing and percent-encoded paths are unsupported. Sharing can fail for unsupported routes or URL-like text suggestions. Guest text editing excludes form fields.

**Couldn't place** keeps the note readable and explains why. Points and areas require the recorded viewport width and height and coordinates on the page. Element and text anchors need one visible, matching target. Missing or ambiguous selectors, changed source text and unsupported targets such as elements inside a shadow root can prevent replay. Share warns when a target has no portable location. Reviewers see only placeable published pins.

### Attachment previews

Treat every file as untrusted. Signature checks cannot establish safety or even guarantee that a file will decode.

- Supported raster images open at full size. MP4 and WebM use browser controls, with duration when available. Codec support varies. There is no separate video duration limit.
- PDF preview requires `application/pdf` and a header at byte zero (`%PDF-1.0` through `%PDF-1.7` or `%PDF-2.0`, followed by a line break). The inline frame is sandboxed without scripts. Some browsers block the viewer or show a blank frame. **Open** uses the same checked PDF blob in a separate tab outside the frame sandbox. The browser may download it instead. Page counts are estimates for files up to 10 MiB. A failed signature check leaves **Download** only.
- **Show text** displays up to 200 KiB of plain text, Markdown, CSV or JSON as literal text. HTML, SVG, XML and unknown formats are download-only. Individual downloads use `application/octet-stream`. **Download all attachments** creates a ZIP. Opening downloaded files outside Hitmark is outside these protections.

## File format and receiver limits

| Format | Limits |
| --- | --- |
| Current v2 `.hitmark` | STORE-only ZIP (`application/zip`), 250 MiB total, up to 512 entries including a UTF-8 `packet.json` of at most 2 MiB. Up to 100 notes and 500 reactions, with at least one note or reaction. |
| V2 files | Up to 20 per note, 1 byte to 50 MiB each. Raw bytes are stored once per SHA-256 digest under `files/<sha256>`. Names are sanitized and limited to 120 characters. |
| Legacy v1 import and upload | UTF-8 JSON (`application/json`), 20 MiB total, 1–100 notes, base64 PNG/JPEG up to 5 MiB decoded per image. Legacy pins use red. |

Note text and each side of a text suggestion are limited to 8,000 characters. Selecting multiple elements can produce multiple notes.

The receiver checks the exact origin, bearer capability and project/review/build. A capability allows multiple reviewer IDs. Personal-link uploads also require a live matching link token. The demo issues up to 32 capabilities per session, including page reloads. The receiver permits two concurrent uploads, 60 requests per minute per capability and up to 500 accepted packets or 2 GiB per window. Body timeouts start at 30 seconds plus one second per 2 MiB, capped at ten minutes. Identical retries return the same receipt. Reusing the submission ID for different feedback from that reviewer returns HTTP 409.

### Expiry and cleanup

Uploads last **60 minutes** by default. Use `npm run review -- --ttl-minutes 1` to test expiry (range 1–1440). After expiry you can still download files and the owner can collect accepted submissions while the server is running. **Ctrl+C** stops all listeners. Relaunch and reload for new grants. A fresh session does not scan earlier directories.

Accepted packets remain on disk until you remove them. The CLI prints the session directory under `~/.local/share/hitmark/review/`. To change the parent, set `HITMARK_REVIEW_SPOOL` to a private, owned real directory outside the package, without symlink components. Session directories use mode `0700` and packets use `0600`. Archive or delete old sessions separately from browser site data. Drafts, imported notes, blobs, seen receipts and owner state can persist on the same origins across restarts. When owner storage is unavailable, notes may last only for the visit.

## Integrate a preview

The [independent SDK examples](../README.md#add-guest-review-to-a-preview-build) need only `projectKey`, `reviewId` and `buildId`. Use a new review ID for each round. Mount guest and owner on their respective pages after the body exists, await `ready` and call `destroy()` on teardown. Both work with files alone, without polling, a receiver or a companion. The regular Hitmark SDK and its ZIP export remain separate.

For the optional callbacks see [review.d.ts](../src/review.d.ts) and [the demo client](../demo/review-client.js). Guest `receiver` enables Send, `identity.verify` verifies personal links and `state` supplies published pins. With state but no receiver, reactions queue in the page for download. Owner `loadIndex` and `loadPacket` enable polling, `publishState` shares resolutions and reactions, and `links` enables link management. Keep the owner source private.

### Standalone upload-only receiver

Use the exact loopback HTTP(S) origin of your trusted local app, without a trailing slash. This example assumes the app runs on port 8080.

```sh
node bin/review.mjs receive \
  --origin http://127.0.0.1:8080 \
  --project acme --review billing --build demo-1 \
  --port 5018 --ttl-minutes 60
```

Pass the private `capability.json` file's `url` and `token` as the guest's `receiver` option. Keep the bearer out of URLs, logs and committed code. Delete the capability file to revoke uploads or stop the process. Normal stop and expiry remove the file. The standalone listener has no owner API, published state or personal-link key. It rejects `via: "link"` uploads. Use typed identities and open the saved files manually on the matching owner page.

## Verify locally

These commands assume the project’s development dependencies and Playwright Chromium are available.

```sh
export HITMARK_TEST_PORT=5017
node --test tests/*.test.mjs
npx playwright test tests/review*.spec.mjs
npm test
```

Node tests cover QR, packets and receivers. The browser tests run headless. Review demo listeners use ephemeral ports. The test companion uses `HITMARK_TEST_PORT`. Fixtures resolve the real path of the system temp directory or an existing `HITMARK_REVIEW_TEST_SCRATCH` parent before creating private spools. Set `HITMARK_SCREENSHOTS_DIR` to a separate output directory for review screenshots. Use another directory for the full suite, which also builds the SDK and captures unrelated examples.
