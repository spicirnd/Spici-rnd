import { localCommands } from '../../public/fly-high/core.mjs';
import { writeFileSync } from 'node:fs';

const commands = localCommands(['stop','pause','resume','mute','unmute','clear','te','en','hi']);
writeFileSync(process.argv[2],JSON.stringify(commands));
