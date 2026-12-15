import type { APIRoute } from 'astro';
import guide from '../content/agent.md?raw';

// Static file at build time: dist/llms.txt, the same Markdown the /agent page shows.
export const GET: APIRoute = () =>
  new Response(guide, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
