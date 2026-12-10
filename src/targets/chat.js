// Default target: Markdown as text/plain plus an HTML flavour with images inlined as data URIs,
// so rich editors (chat apps, docs) receive the pictures and plain fields receive the text.
//
// Plain-text pastes cannot carry images. So when the companion is reachable, the batch is also
// saved to ~/.hitmark/inbox/<batch>/ and the text/plain flavour points at the saved files by
// ABSOLUTE path (a local agent can open them). When it is offline, the text keeps relative paths
// and says plainly that the attachments were not included.
const MAX_INLINE = 8 * 1024 * 1024;
const OFFLINE_HINT = (n, word = 'Image', off = false) => `${n === 1 ? word : word + 's'} not included in plain-text paste - ${off ? 'use' : 'start companion or use'} Export .zip`;

const toDataURI = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

export default {
  id: 'chat',
  label: 'Copy for chat',
  description: 'Markdown + inline images; saves files if companion runs',
  icon: 'copy',
  finishes: true,
  async run(ctx) {
    const nAtt = ctx.names.size;
    // Resolves to the companion's save result, or { offline } / { error } (never rejects).
    const saved = (async () => {
      const c = await ctx.companion.check();
      if (!c || !c.ok) return { offline: true, disabled: !!c?.disabled };
      try {
        return await ctx.companion.save();
      } catch (e) {
        return { error: e };
      }
    })();
    const absFor = (dir) => (n) => `${dir}/attachments/${n}`;
    const text = saved.then((r) =>
      r.markdownAbs ? r.markdownAbs : ctx.markdown({ attachmentsMissing: nAtt > 0 }),
    );
    let inlined = 0;
    const html = (async () => {
      const uris = new Map();
      for (const f of await ctx.files()) {
        if (f.type.startsWith('image/') && f.blob.size <= MAX_INLINE) {
          uris.set(f.name, await toDataURI(f.blob));
          inlined++;
        }
      }
      const r = await saved;
      return new Blob([ctx.html({ srcFor: (name) => uris.get(name), pathFor: r.dir ? absFor(r.dir) : undefined })], { type: 'text/html' });
    })();
    // Must start inside the click: pass promises, no await before this call.
    await ctx.clipboard.write({ 'text/plain': text.then((s) => new Blob([s], { type: 'text/plain' })), 'text/html': html });
    const r = await saved;
    const n = ctx.batch.annotations.length;
    const message = `Copied ${n} annotation${n === 1 ? '' : 's'} for chat`;
    const inl = inlined ? ` · ${inlined} image${inlined === 1 ? '' : 's'} inline in rich text` : '';
    if (r.dir) return { message, detail: `Files saved to ${r.dir}${inl}`, saved: r.dir };
    if (!nAtt) return { message, detail: r.error ? `Companion save failed: ${r.error.message}` : 'Text only (no images attached)' };
    const images = ctx.batch.annotations.reduce((s, a) => s + (a.attachments || []).filter((x) => (x.type || '').startsWith('image/')).length, 0);
    return { message, detail: `${OFFLINE_HINT(nAtt, images === nAtt ? 'Image' : 'File', r.disabled)}${r.error ? ` (companion save failed: ${r.error.message})` : ''}`, warn: true };
  },
};
