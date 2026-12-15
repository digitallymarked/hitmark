import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { initials, validIdentity } from '../src/review-identity.js';
import { validateOwnerState } from '../src/review-packet.js';
import { RequestError } from './review-receiver.mjs';

const id = () => randomBytes(16).toString('hex');
const now = () => new Date().toISOString();

function device(agent) {
  const platform = /Mobile|Android|iPhone/i.test(agent) ? 'phone' : 'desktop';
  const browser = /Firefox|FxiOS/.test(agent) ? 'Firefox' : /Edg/.test(agent) ? 'Edge'
    : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'other';
  return platform + ' · ' + browser;
}

export function linkRegistry({ projectKey, reviewId }, origin, exp) {
  const key = randomBytes(32);
  const links = new Map();
  const sign = body => createHmac('sha256', key).update(body).digest('base64url');

  function verify(token) {
    if (typeof token !== 'string' || Date.now() >= Date.parse(exp)) return;
    const [body, mac, ...extra] = token.split('.');
    if (extra.length || !/^[\w-]{43}$/.test(mac ?? '') || !timingSafeEqual(Buffer.from(mac), Buffer.from(sign(body)))) return;
    const payload = JSON.parse(Buffer.from(body, 'base64url'));
    const record = links.get(payload.lid);
    if (record && !record.revoked && record.rid === payload.rid && payload.exp === exp
      && payload.scope[0] === projectKey && payload.scope[1] === reviewId) return record;
  }

  return {
    create(input) {
      if (Date.now() >= Date.parse(exp)) throw new RequestError(410, 'Review expired');
      if (!validIdentity(input?.name, input?.color)) throw new RequestError(400, 'Invalid name or color');
      const { name, color } = input;
      const lid = id(), rid = id();
      const payload = { v: 1, lid, rid, name, color, scope: [projectKey, reviewId], exp };
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const token = body + '.' + sign(body);
      const url = origin + '/#r=' + token;
      links.set(lid, { lid, rid, name, color, url, createdAt: now(), revoked: false, lastSeenAt: null, devices: new Set() });
      return { lid, rid, url, token };
    },
    list: () => Array.from(links.values(), link => ({ ...link, devices: [...link.devices] })),
    revoke(lid) {
      const record = links.get(lid);
      if (!record) throw new RequestError(404, 'Unknown link');
      record.revoked = true;
    },
    verifyLink: (token, rid) => verify(token)?.rid === rid,
    identify(token, agent) {
      const link = verify(token);
      if (!link) throw new RequestError(Date.now() >= Date.parse(exp) ? 410 : 401, 'Personal link revoked or invalid');
      link.lastSeenAt = now();
      link.devices.add(device(agent));
      const { rid, name, color } = link;
      return { rid, name, color, exp };
    },
  };
}

// Keep attachments on disk. A guest ref can be sent back as a reaction target
// without disclosing the author's private ID, including for legacy notes.
export function publishedState() {
  const aliases = new Map();
  const authors = new Map();
  const notes = new Map();
  const guestVotes = new Map();
  let ownerVotes = new Map();
  let resolved = [];
  let updatedAt = now();

  function canonical(ref) {
    const [author, note] = ref.split(':');
    return (aliases.get(author) ?? author) + ':' + note;
  }

  function apply(votes, reactor, items) {
    for (const { note, emoji, op, at } of items) {
      const ref = canonical(note);
      if (!votes.has(ref)) votes.set(ref, new Map());
      const group = votes.get(ref);
      const key = reactor + ':' + emoji;
      const time = Date.parse(at);
      if (!group.has(key) || group.get(key).time <= time) group.set(key, { reactor, emoji, op, time });
    }
  }

  return {
    accept(packet, at) {
      const { id: rid, name, color } = packet.reviewer ?? { id: packet.guestId, name: packet.name, color: null };
      if (!authors.has(rid)) {
        const alias = id();
        aliases.set(alias, rid);
        authors.set(rid, { alias });
      }
      const author = authors.get(rid);
      const time = Date.parse(packet.sentAt ?? at);
      if (author.time === undefined || author.time <= time) Object.assign(author, { time, name, color, initials: initials(name) });
      for (const { id, attachments, ...note } of packet.notes) {
        const key = rid + ':' + id;
        if (!notes.has(key) || notes.get(key).time <= time) {
          notes.set(key, { time, author, note: { ref: author.alias + ':' + id, ...note, attachmentCount: attachments.length } });
        }
      }
      apply(guestVotes, rid, packet.reactions ?? []);
      updatedAt = at;
      return author.alias;
    },
    publish(input) {
      try { validateOwnerState(input); } catch (error) { throw new RequestError(422, error.message); }
      ownerVotes = new Map();
      apply(ownerVotes, 'owner', input.reactions);
      resolved = input.resolved.map(canonical);
      updatedAt = now();
    },
    snapshot(viewer) {
      const result = { updatedAt, notes: [], reactions: {}, resolved: [] };
      const hidden = new Set(resolved);
      for (const [key, { note, author: { alias, name, color, initials } }] of notes) {
        result.notes.push({ ...note, author: { alias, name, color, initials } });
        if (hidden.has(key)) result.resolved.push(note.ref);
        const counts = new Map();
        for (const votes of [guestVotes, ownerVotes]) {
          for (const { op, emoji, reactor } of votes.get(key)?.values() ?? []) {
            if (op === 'remove') continue;
            if (!counts.has(emoji)) counts.set(emoji, { emoji, count: 0, mine: false });
            const item = counts.get(emoji);
            item.count++;
            if (reactor === viewer) item.mine = true;
          }
        }
        result.reactions[note.ref] = [...counts.values()];
      }
      return result;
    },
  };
}
