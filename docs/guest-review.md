# Hitmark guest review

Send feedback as a `.hitmark` file by default. It works without a Hitmark account, receiver, or shared database. The optional temporary receiver accepts the same file format and saves it to disk so the owner can check an inbox instead of opening each file. The standard SDK and its ZIP export are unchanged; guest review is an explicit opt-in.

## Run the two-person demo on this Mac

From the Hitmark checkout, with Node.js 18 or newer:

```sh
npm run review
# Same command without npm: node bin/review.mjs demo
# From an installation: hitmark-review demo
```

| Role | Address | What it does |
| --- | --- | --- |
| Reviewer | [http://127.0.0.1:4998/](http://127.0.0.1:4998/) | Annotate the Acme billing page. Preview, download, or send feedback. |
| Owner | [http://127.0.0.1:4996/](http://127.0.0.1:4996/) | Open a feedback file or use **Check inbox** to pull locally accepted packets. |
| Upload receiver | `http://127.0.0.1:4995/upload` | Receives POSTs and CORS preflights only. Nothing to open here. |

Both demo pages use the same path (`/`) and project/review/build (`acme` / `billing` / `demo-1`). The reviewer opens the demo link; the page gets a temporary upload capability without a login or copying a secret. The owner inbox is served only by the owner origin. These are local-only links, not invitations that will load on someone else's computer.

### Try both delivery paths

1. Open the reviewer link in two separate browser profiles, or use one regular window and one private window. Keep the owner link in a regular window. Verify each reviewer sees only their own browser draft.
2. In the first reviewer window, add a point or area note, then open **Share feedback**. Review what will be included, optionally enter your name and select an image, and **Download feedback**. On the owner page, choose **Open feedback file** and open the `.hitmark` file. Open it again and verify it does not duplicate.
3. In the second reviewer window, make a different note or a text suggestion and choose **Send feedback**. On the owner page, choose **Check inbox**. Verify that both submissions are visible, their notes show on the matching page, and resolve/reopen stays local to the owner. Refresh to test draft and inbox persistence.
4. For a short test, stop the demo and use `npm run review -- --ttl-minutes 1`. Reload the reviewer page. After expiry, try sending: no more uploads are accepted. You can still download the feedback file and open it on the owner page. Relaunch the demo and reload the reviewer page for a fresh upload window.

## Stop, relaunch, and clean up

- Uploads expire after **60 minutes** by default. `--ttl-minutes` accepts `1`–`1440`. The terminal prints the expiry, and the reviewer page shows the deadline. The owner can still collect accepted feedback after expiry until you stop the process.
- **Ctrl-C** stops all listeners and invalidates their capabilities. Relaunching makes a fresh receiver and a new packet directory; the new inbox does not scan older sessions. Open earlier `.hitmark` files manually if you haven't collected them. Browser drafts and owner state are separate from the receiver; relaunching on the same ports does not clear them.
- Accepted files are private on disk, not auto-deleted. The CLI prints the exact session directory under `~/.local/share/hitmark/review/`. Archive or delete that session directory after collection, and clear the relevant browser site data if you want to reset the demo. This does not recall copies already downloaded or sent elsewhere.
- Set `HITMARK_REVIEW_SPOOL` to use another directory outside the package. Use a real path you own and keep it private (mode `0700`). Each session gets a new private subdirectory; packet files are mode `0600`. If a port is busy, stop the process using it or pass `--guest-port`, `--owner-port`, and/or `--receiver-port` after `npm run review --`.

## Use the upload-only receiver with a different local app

The file-only workflow does not need this command. For an app running on `http://127.0.0.1:8080`, for example:

```sh
node bin/review.mjs receive \
  --origin http://127.0.0.1:8080 \
  --project acme --review billing --build demo-1 \
  --port 4995 --ttl-minutes 60
```

Use the browser's exact loopback HTTP(S) origin (no trailing slash). The command prints only the upload URL, expiry and private file paths. `capability.json` contains `url`, `token`, and `expiresAt`; use `url` and `token` as the `receiver` option to `mountGuestReview` on your trusted local page. Keep the token out of URLs, logs, packets and checked-in code. Run one receiver per guest on its own port if you need separate standalone capabilities. A capability authorizes uploads for the review. Multiple reviewers can use it, and typed identities are self-reported. Remove its capability file to revoke it, or stop the process to invalidate the whole window. The file is removed on normal stop/expiry; after a crash, an old file is no longer usable and can be removed with that session directory.

The standalone listener has no owner API or personal link key. It rejects v2 packets with `via: "link"`. Open the saved `.hitmark` files in `mountReviewInbox` on the matching app. The demo owner page instead uses a dedicated read endpoint (`GET /api/review-inbox`) on port `4996`. The demo reviewer page requests its ability to upload through `POST /api/review-capability` on port `4998`; neither endpoint exists on the upload listener.

## Limits and trust model

- The receiver accepts v1 UTF-8 JSON (`application/json`) and v2 STORE ZIPs (`application/zip`). The current browser UI uses v1. Keep the build ID fixed for a review, and use a new review ID for a new round. Treat names as self-reported. Check the preview and do not put credentials or sensitive data in free-text notes or screenshots.
- The v1 packet limit is 20 MiB UTF-8 JSON, with 1–100 notes. Images are opt-in PNG/JPEG, up to 5 MiB decoded per image. Signature checks do not prove an image is safe or fully decodable. Anchors use safe relative paths only (no query, fragment, or percent-encoded segments). Feedback from an old build is not replayed on the current one.
- V2 allows up to 250 MiB per container. Its `packet.json` manifest (2 MiB maximum) contains up to 100 notes and 500 reactions. Each note can reference up to 20 files of up to 50 MiB each, stored as `files/<sha256>`. Treat all attachments as untrusted.
- The demo exposes sent notes, author names and colors, attachment counts, reaction totals and resolution to other reviewers through the guest state API. Files remain owner-only. Guest references use a per-window alias in place of the author ID. The reviewer header selects the viewer's own reactions and is self-reported.
- Use `--demo-links "Dana R.:blue,Sam K.:teal"` to print private links when starting the demo. Anyone with a link can submit as that reviewer. Links expire with the upload window or on revocation through the owner API. The owner inbox lists receipts and serves each original packet separately.
- Uploads require an expiring bearer, exact origin, and matching project/review/build. The receiver allows two active uploads and up to 60 requests per minute per capability, with up to 500 accepted packets or 2 GiB per window. Identical retries return the same receipt; a submission ID conflict returns `409`. No packet arrives retroactively after a shutdown or expiry: retry the send while the session is live, or use the file.
- The owner port is a local trust boundary, not a user account. Other browser origins cannot read it through their scripts, but anyone with access to this Mac can open the owner link. Use a trusted machine. Do not proxy, tunnel, host, or expose any of these listeners, and never expose the companion. For another person's machine, use a sanitized preview with file handoff over your existing private channel.

## Protocol tests

```sh
node --test tests/*.test.mjs
```

The tests use ephemeral loopback ports and isolated directories under the system temporary directory (`os.tmpdir()`). Set `HITMARK_REVIEW_TEST_SCRATCH` to an existing scratch parent to run them elsewhere. No companion or browser test port is used.
