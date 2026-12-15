import { buildHitmark, canonical, sha256 } from './review-packet.js';
import { deviceLabel } from './review-identity.js';

export function manifest(scope, { id, name, color, via }, notes, reactions, sentAt = new Date().toISOString()) {
  return { version: 2, ...scope, reviewer: { id, name, color, via }, device: deviceLabel(navigator.userAgent), sentAt, notes, reactions };
}

export async function pack(packet, files = new Map()) {
  const body = canonical(packet) + [...files.keys()].sort().join('');
  const submissionId = await sha256(new TextEncoder().encode(body));
  return { submissionId, zip: await buildHitmark({ ...packet, submissionId }, files) };
}

export async function deliver(receiver, reviewer, zip, signal) {
  const headers = { 'Content-Type': 'application/zip', Authorization: 'Bearer ' + receiver.token };
  if (reviewer.via === 'link') headers['X-Hitmark-Link'] = reviewer.token;
  const request = new AbortController();
  const abort = () => request.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, Math.min(600000, 30000 + zip.size / 2097152 * 1000));
  let response, result;
  try {
    response = await fetch(receiver.url, {
      method: 'POST', headers, body: zip, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: request.signal,
    });
    if (response.ok) result = await response.json().catch(() => null);
  } catch {
    throw new Error('Couldn’t reach the receiver. Try again or download the file.');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
  if ([401, 403, 410].includes(response.status)) {
    throw new Error('This send link has expired or been revoked. Download the file instead.');
  }
  if (!response.ok || result?.ok !== true || typeof result.receipt !== 'string' || !result.receipt.trim()) {
    throw new Error('The receiver did not confirm delivery. Try again or download the file.');
  }
}
