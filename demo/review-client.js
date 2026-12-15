import { mountGuestReview, mountReviewInbox } from '/src/review.js';

const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'demo-1' };
const { role, expires } = document.querySelector('script[data-role][data-expires]').dataset;
const options = {
  headers: { 'X-Hitmark-Review': 'local' }, credentials: 'omit', redirect: 'error', referrerPolicy: 'same-origin', cache: 'no-store',
};

function status(message) {
  const line = document.createElement('p');
  line.setAttribute('role', 'status');
  line.textContent = message;
  document.querySelector('footer').append(line);
  return line;
}

if (role === 'guest') {
  let receiver;
  try {
    const response = await fetch('/api/review-capability', { ...options, method: 'POST' });
    if (response.ok) receiver = await response.json();
  } catch {
    // Feedback files still work when the temporary receiver is unavailable.
  }
  const unavailable = 'Direct uploads are unavailable. Download a .hitmark file, or relaunch the local demo and reload this page.';
  if (receiver) {
    const time = new Date(expires);
    const line = status(`Direct uploads expire at ${time.toLocaleString()}. You can still download a .hitmark file after expiry.`);
    setTimeout(() => { line.textContent = unavailable; }, Math.max(0, time - Date.now()));
  } else {
    status(unavailable);
  }
  mountGuestReview({ ...scope, receiver });
} else {
  mountReviewInbox({
    ...scope,
    async loadPackets() {
      const response = await fetch('/api/review-inbox', options);
      if (!response.ok) throw new Error('Could not check the local inbox. Import a .hitmark file or try again.');
      const packets = [];
      for (const { receipt } of await response.json()) {
        const file = await fetch('/api/review-inbox/' + receipt, options);
        if (!file.ok) throw new Error('Could not load feedback.');
        if (file.headers.get('content-type')?.startsWith('application/json')) packets.push(await file.json());
      }
      return packets;
    },
  });
}
