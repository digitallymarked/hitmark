import { createRegistry } from './registry.js';
import chat from './chat.js';
import paths from './paths.js';
import files from './files.js';
import zip from './zip.js';

export const createTargets = (custom) => createRegistry([chat, paths, files, zip], custom);
