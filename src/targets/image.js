// One image as PNG: the annotated screenshot if there is one, otherwise the chosen/first image.
export default {
  id: 'image',
  label: 'Copy image',
  description: 'Annotated screenshot or first image, as PNG',
  icon: 'image',
  finishes: false,
  async run(ctx) {
    const pick = ctx.pickImage();
    if (!pick) throw new Error('No image yet. Capture an annotated screenshot or attach an image first.');
    await ctx.clipboard.write({ 'image/png': ctx.toPNG(pick.blobPromise) });
    return { message: 'Copied image', detail: pick.name };
  },
};
