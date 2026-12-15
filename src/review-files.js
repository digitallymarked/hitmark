import { h } from './dom.js';
import { button } from './review-ui.js';
import { makeZip } from './zip.js';

function previewType({ name, type }) {
  type = type.toLowerCase();
  if (/\.(?:svgz?|x?html?|xml|mhtml)$/i.test(name) || /html|xml|svg/.test(type)) return '';
  if (/^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/(mp4|webm)|application\/pdf)$/.test(type)) return type;
  if (/^(text\/(plain|markdown|csv)|application\/json)$/.test(type)
    || (type === 'application/octet-stream' && /\.(md|markdown|txt|csv|json)$/i.test(name))) return 'text/plain';
  return '';
}

function fullSize(parent, src, alt) {
  const dialog = h('dialog', { class: 'viewer', 'aria-label': alt },
    button('Close', () => dialog.close()), h('img', { src, alt }));
  parent.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}

export function attachments(items, read, signal, report) {
  const list = h('div', { class: 'attachments' });
  const urls = [];
  function url(blob) {
    const src = URL.createObjectURL(blob);
    urls.push(src);
    return src;
  }
  signal.addEventListener('abort', () => urls.forEach(src => URL.revokeObjectURL(src)), { once: true });

  const files = items.map(async item => {
    const card = h('div', { class: 'card' }, h('p', { dir: 'auto' }, item.name));
    list.append(card);
    try {
      const file = await read(item.sha256);
      if (signal.aborted) return;
      const type = previewType(item);
      const src = url(file.slice(0, file.size, 'application/octet-stream'));
      const info = h('span', { class: 'meta' }, file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB');
      const row = h('div', { class: 'line' }, info, h('a', { href: src, download: item.name }, 'Download'));
      card.append(row);
      if (type.startsWith('image/')) {
        const image = url(file.slice(0, file.size, type));
        card.append(button(h('img', { src: image, alt: item.name }), () => fullSize(card, image, item.name), { class: 'thumbnail' }));
      } else if (type.startsWith('video/')) {
        const video = h('video', { controls: true, muted: true, playsinline: '', preload: 'metadata', src: url(file.slice(0, file.size, type)) });
        video.onloadedmetadata = () => {
          if (Number.isFinite(video.duration)) info.append(' · ' + Math.floor(video.duration / 60) + ':' + String(Math.floor(video.duration % 60)).padStart(2, '0'));
        };
        card.append(video);
      } else if (type === 'application/pdf') {
        const pdf = url(file.slice(0, file.size, type));
        row.append(h('a', { href: pdf, target: '_blank', rel: 'noopener noreferrer' }, 'Open'));
        card.append(h('iframe', { sandbox: '', title: item.name, src: pdf }));
        if (file.size <= 10 * 1024 * 1024) {
          const count = (await file.text()).match(/\/Type\s*\/Page\b/g)?.length;
          if (count) info.append(' · ' + count + (count === 1 ? ' page' : ' pages'));
        }
      } else if (type === 'text/plain') {
        const pre = h('pre', { hidden: true, dir: 'auto' });
        const toggle = button('Show text', async () => {
          pre.hidden = !pre.hidden;
          toggle.textContent = pre.hidden ? 'Show text' : 'Hide text';
          toggle.setAttribute('aria-expanded', String(!pre.hidden));
          if (!pre.hidden) pre.textContent = await file.slice(0, 204800).text() + (file.size > 204800 ? '\n… Preview limited to 200 KB.' : '');
        }, { 'aria-expanded': 'false' });
        row.append(toggle);
        card.append(pre);
      }
      return { name: item.name, data: file };
    } catch { card.append('Attachment unavailable.'); }
  });

  list.append(button('Download all attachments', async () => {
    try {
      const entries = await Promise.all(files);
      const archive = await makeZip(entries.map(({ name, data }, i) => ({ name: (i + 1) + '-' + name, data })));
      if (!signal.aborted) h('a', { href: url(archive), download: 'attachments.zip' }).click();
    } catch { report('Could not download attachments.'); }
  }));
  return list;
}
