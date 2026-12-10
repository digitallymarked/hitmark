import { registerTarget } from './registry.js';
import chat from './chat.js';
import paths from './paths.js';
import files from './files.js';
import zip from './zip.js';

[chat, paths, files, zip].forEach(registerTarget);
export * from './registry.js';
