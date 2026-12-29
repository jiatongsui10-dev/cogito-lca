import os from 'node:os';
import path from 'node:path';
import {startServer} from './server.mjs';

const dir=process.env.COGITO_LCA_DATA||path.join(os.homedir(),'.cogito-lca');
const app=await startServer({dir,port:+(process.env.COGITO_LCA_PORT||0)});
if(process.parentPort)process.parentPort.postMessage({url:app.url});else console.log('Cogito LCA: '+app.url);
const stop=()=>{app.close();process.exit(0);};
process.on('SIGINT',stop);process.on('SIGTERM',stop);
process.parentPort?.on('message',({data})=>{if(data==='close')stop();});
