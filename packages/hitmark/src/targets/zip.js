// Download a .zip: notes.md (relative paths), batch.json, attachments/.
import { makeZip } from '../zip.js';

export default {
  id: 'zip',
  label: 'Export',
  description: 'Download notes and attachments as a ZIP file',
  icon: 'download',
  finishes: true,
  async run(ctx) {
    const files = await ctx.files();
    const zip = await makeZip([
      { name: 'notes.md', data: ctx.markdown() },
      { name: 'batch.json', data: ctx.json() },
      ...files.map((f) => ({ name: `attachments/${f.name}`, data: f.blob })),
    ]);
    const name = `hitmark-${ctx.slug}-${ctx.stamp}.zip`;
    ctx.download(zip, name);
    return { message: `Exported ${name}`, detail: `${files.length + 2} files, ${(zip.size / 1024).toFixed(0)} KB` };
  },
};
