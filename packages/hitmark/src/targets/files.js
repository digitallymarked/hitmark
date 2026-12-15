// macOS: the companion saves the batch, then puts notes.md + every attachment on the system
// pasteboard as file URLs (NSPasteboard writeObjects), so Cmd+V in a chat app or Finder pastes files.
export default {
  id: 'files',
  label: 'Copy files',
  description: 'notes.md + attachments as files (macOS)',
  icon: 'clip',
  finishes: true,
  requires: 'companion-mac',
  async run(ctx) {
    const r = await ctx.companion.save({ pasteboard: true });
    const pb = r.pasteboard || {};
    if (!pb.ok) throw new Error(pb.error || 'The companion could not write to the pasteboard');
    return { message: `Copied ${pb.readBack.length} file${pb.readBack.length === 1 ? '' : 's'} to the pasteboard`, detail: r.dir };
  },
};
