import { registerTarget } from './registry.js';
import chat from './chat.js';
import paths from './paths.js';
import files from './files.js';
import image from './image.js';
import zip from './zip.js';

[chat, paths, files, image, zip].forEach(registerTarget);
export * from './registry.js';
