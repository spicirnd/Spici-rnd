import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { localCommands } from '../../../public/fly-high/core.mjs';

const file = process.argv[2];
const commands = localCommands(['stop','mute','pause','en','te','hi','clear']);
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,JSON.stringify(commands));
