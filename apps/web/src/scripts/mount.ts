import { hitmark } from './hitmark';

// Dogfooding: every page of hitmark.dev runs the real overlay.
hitmark().catch((error) => console.error('hitmark failed to mount', error));
