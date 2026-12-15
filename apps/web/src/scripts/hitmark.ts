import type { HitmarkHandle } from 'hitmark';

// One shared mount for the whole page. The SDK is the workspace package (packages/hitmark),
// imported the way an app would: a dynamic import, so it loads after first paint.
// No companion: a hosted page must never reach for 127.0.0.1.
let handle: Promise<HitmarkHandle> | undefined;

export function hitmark(): Promise<HitmarkHandle> {
  handle ??= import('hitmark').then(async ({ mountHitmark }) => {
    const h = mountHitmark({ projectKey: 'hitmark.dev', companion: false });
    await h.ready;
    return h;
  });
  return handle;
}
