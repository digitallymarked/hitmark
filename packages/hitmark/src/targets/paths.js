// Saves the batch to ~/.hitmark/inbox/<batch>/ through the companion and copies Markdown
// that points at the saved files by absolute path (for local agents that read files).
export default {
  id: 'paths',
  label: 'Copy with file paths',
  description: 'Saves to ~/.hitmark/inbox, absolute paths',
  icon: 'folder',
  finishes: true,
  requires: 'companion',
  async run(ctx) {
    const saved = ctx.companion.save();
    const text = saved.then((r) => new Blob([r.markdownAbs], { type: 'text/plain' }));
    try {
      await ctx.clipboard.write({ 'text/plain': text });
    } catch (e) {
      await saved; // surfaces the companion error (offline, etc.) instead of a generic clipboard one
      throw e;
    }
    const r = await saved;
    const n = ctx.batch.annotations.length;
    const message = r.files.length
      ? `Saved ${r.files.length} file${r.files.length === 1 ? '' : 's'} and copied paths`
      : `Copied ${n} note${n === 1 ? '' : 's'}`;
    return { message, detail: r.dir };
  },
};
