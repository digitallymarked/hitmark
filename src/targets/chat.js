// Default target: Markdown as text/plain plus an HTML flavour with images inlined as data URIs,
// so rich editors (chat apps, docs) receive the pictures and plain fields receive the text.
const MAX_INLINE = 8 * 1024 * 1024;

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
  description: 'Markdown + inline images (rich paste)',
  icon: 'copy',
  finishes: true,
  async run(ctx) {
    const md = ctx.markdown();
    let inlined = 0;
    const html = (async () => {
      const uris = new Map();
      for (const f of await ctx.files()) {
        if (f.type.startsWith('image/') && f.blob.size <= MAX_INLINE) {
          uris.set(f.name, await toDataURI(f.blob));
          inlined++;
        }
      }
      return new Blob([ctx.html({ srcFor: (name) => uris.get(name) })], { type: 'text/html' });
    })();
    await ctx.clipboard.write({ 'text/plain': new Blob([md], { type: 'text/plain' }), 'text/html': html });
    const n = ctx.batch.annotations.length;
    return { message: `Copied ${n} annotation${n === 1 ? '' : 's'} for chat`, detail: inlined ? `${inlined} image${inlined === 1 ? '' : 's'} inline in the rich-text copy` : 'Text only (no images attached)' };
  },
};
