import os from 'node:os';
import path from 'node:path';
import {startServer} from './server.mjs';

const dir=process.env.COGITO_LCA_DATA||path.join(os.homedir(),'.cogito-lca');
// The desktop app names the key when it starts the service again behind an open window. Programs started from here must not see it.
const secret=process.env.COGITO_LCA_KEY;delete process.env.COGITO_LCA_KEY;
const app=await startServer({dir,port:+(process.env.COGITO_LCA_PORT||0),secret});
if(process.parentPort)process.parentPort.postMessage({url:app.url});else console.log('Cogito LCA: '+app.url);
const stop=()=>{app.close();process.exit(0);};
process.on('SIGINT',stop);process.on('SIGTERM',stop);
process.parentPort?.on('message',({data})=>{if(data==='close')stop();});
