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
  mountGuestReview({
    ...scope, receiver,
    identity: {
      async verify(token) {
        const response = await fetch('/api/review-identity', { ...options, method: 'POST',
          headers: { ...options.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
        if (!response.ok) throw new Error('Invalid personal link.');
        return response.json();
      },
    },
    async state(id) {
      const response = await fetch('/api/review-state', { ...options, headers: { ...options.headers, 'X-Hitmark-Reviewer': id } });
      if (!response.ok) throw new Error('Review state unavailable.');
      return response.json();
    },
  });
} else {
  async function request(path, method = 'GET', body) {
    const response = await fetch('/api/review-' + path, { ...options, method,
      headers: { ...options.headers, ...(body && { 'Content-Type': 'application/json' }) },
      body: JSON.stringify(body) });
    if (!response.ok) throw new Error('Review request failed.');
    return response;
  }

  mountReviewInbox({
    ...scope,
    loadIndex: async () => (await request('inbox')).json(),
    async loadPacket(receipt) {
      const file = await request('inbox/' + encodeURIComponent(receipt));
      return { bytes: await file.arrayBuffer(), alias: file.headers.get('X-Hitmark-Alias') };
    },
    publishState: async state => { await request('state', 'PUT', state); },
    links: {
      list: async () => (await request('links')).json(),
      create: async input => (await request('links', 'POST', input)).json(),
      revoke: async lid => { await request('links/' + encodeURIComponent(lid) + '/revoke', 'POST'); },
    },
  });
}
