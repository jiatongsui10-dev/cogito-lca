import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';

const isWindows = process.platform === 'win32';
const sensitiveEnvName = /KEY|TOKEN|SECRET|PASS|AUTH/i;
const KNOWN_CLIS = [
  { id: 'antigravity', command: 'agy', name: 'Antigravity CLI (agy)', type: 'agy-cli',
    recommendedArgs: '-p --output-format text', inputMode: 'stdin' },
  { id: 'claude-cli', command: 'claude', name: 'Claude Code CLI', type: 'claude-cli', recommendedArgs: '-p --output-format text',
    npmJsFallback: '@anthropic-ai/claude-code/cli.js' },
];

function envEntries(envText) {
  const entries = [];
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([a-z_][a-z0-9_]*)\s*=(.*)$/i);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.trim().replace(/^(["'])(.*)\1$/, '$2');
    entries.push({ key, value, line });
  }
  return entries;
}

export function parseEnvText(envText = '') {
  return Object.fromEntries(envEntries(envText).map(({ key, value }) => [key, value]));
}

export function cliEnvOverrides(provider) {
  const parsed = parseEnvText(provider.envText || '');
  const overrides = isWindows
    ? Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key.toUpperCase(), value]))
    : parsed;
  const keyName = provider.apiKeyEnv?.trim();
  const key = provider.apiKey?.trim();
  if (provider.id !== 'claude' && keyName && key) {
    overrides[isWindows ? keyName.toUpperCase() : keyName] = key;
  }
  return overrides;
}

export function maskSecret(value) {
  return value.length > 8 ? `${value.slice(0, 4)}•••${value.slice(-4)}` : '••••';
}

export function maskEnvText(envText = '') {
  return envEntries(envText).map(({ key, value, line }) =>
    sensitiveEnvName.test(key) ? `${key}=${maskSecret(value)}` : line,
  ).join('\n');
}

export function redactCliOutput(text, envOverrides, apiKey, { minEnvLength = 1 } = {}) {
  const secrets = Object.entries(mergeEnv(envOverrides))
    .filter(([key, value]) => sensitiveEnvName.test(key) && value?.length >= minEnvLength)
    .map(([, value]) => value);
  if (apiKey) secrets.push(apiKey);
  for (const secret of [...new Set(secrets)].sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(secret, '••••');
  }
  return text;
}

export function summarizeCliVersion(stdout = '', stderr = '') {
  const firstLine = (stdout.trim() || stderr.trim()).split(/\r?\n/, 1)[0];
  // Single-character environment flags should not replace digits in version numbers.
  return redactCliOutput(firstLine, undefined, undefined, { minEnvLength: 8 }).slice(0, 200);
}

export function parseCommandArgs(argsStr) {
  const args = [];
  let value = '';
  let quote = '';
  let started = false;
  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];
    if (ch === '\\' && quote !== "'") {
      let end = i + 1;
      while (argsStr[end] === '\\') end++;
      const next = argsStr[end];
      const count = end - i;
      const beforeQuote = next === (quote || '"') || (!quote && next === "'");
      value += '\\'.repeat(beforeQuote ? Math.floor(count / 2) : count);
      i = end - 1;
      if (beforeQuote && count % 2 !== 0) {
        value += next;
        i++;
      }
    } else if (ch === quote) {
      quote = '';
    } else if (!quote && (ch === "'" || ch === '"')) {
      quote = ch;
    } else if (!quote && /\s/.test(ch)) {
      if (started) args.push(value);
      value = '';
      started = false;
      continue;
    } else {
      value += ch;
    }
    started = true;
  }
  if (quote) throw new Error('CLI 参数模板中有未闭合的引号');
  if (started) args.push(value);
  return args;
}

export function mergeEnv(overrides) {
  const env = {};
  for (const [name, value] of [...Object.entries(process.env), ...Object.entries(overrides || {})]) {
    const key = isWindows ? name.toUpperCase() : name;
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

function resolveFile(candidate) {
  try {
    if (!fs.statSync(candidate).isFile()) return null;
    const ext = path.extname(candidate).toLowerCase();
    const runner = ['.js', '.mjs', '.cjs'].includes(ext) ? 'node'
      : isWindows && ['.cmd', '.bat'].includes(ext) ? 'cmd' : 'direct';
    if (!isWindows && runner === 'direct') fs.accessSync(candidate, fs.constants.X_OK);
    return { found: true, resolvedPath: path.resolve(candidate), runner };
  } catch {
    return null;
  }
}

function* cliCandidates(command, skipWhere) {
  const ext = isWindows && !path.extname(command) ? ['.exe','.com','.cmd','.bat'] : [''];
  if (isWindows && !skipWhere && !/[<>"|?*\r\n]/.test(command)) {
    const where = path.join(process.env.SystemRoot || 'C:\\Windows','System32','where.exe');
    const result = spawnSync(where, ['/F', '$PATH:' + command], {encoding:'utf8',windowsHide:true,timeout:1000});
    if (result.status === 0) {
      for (const file of result.stdout.trim().split(/\r?\n/)) yield file.replace(/^"|"$/g,'');
    }
  }
  const dirs = (process.env.PATH || '').split(path.delimiter).map(d=>d.replace(/^"|"$/g,''));
  for (const dir of dirs.filter(d=>path.isAbsolute(d))) {
    for (const suffix of ext) yield path.join(dir,command+suffix);
  }
  const home = os.homedir();
  if (isWindows) {
    const { APPDATA, LOCALAPPDATA } = process.env;
    if (APPDATA) {
      const js = KNOWN_CLIS.find(c=>c.command===command)?.npmJsFallback;
      if (js) yield path.join(APPDATA,'npm','node_modules',js);
      yield path.join(APPDATA,'npm',path.extname(command)?command:command+'.cmd');
    }
    if (LOCALAPPDATA && /^agy(?:\.exe)?$/i.test(command)) yield path.join(LOCALAPPDATA,'agy','bin','agy.exe');
  }
  const file = isWindows && !path.extname(command) ? command+'.exe' : command;
  for (const sub of ['.local','.cargo']) yield path.join(home,sub,'bin',file);
  if (!isWindows) for (const dir of ['/opt/homebrew/bin','/usr/local/bin','/usr/bin']) yield path.join(dir,file);
}

const commands = { codex:'codex', claude:'claude', antigravity:'agy' };
const cache = new Map();
const pending = new Map();
// How the last lookup per engine was answered (memory, stale, disk, pending or scan) and how long
// it took, for the turn timing. Holds no paths or versions.
const lookups = new Map();
export function lastCliLookup(engine) {
  const value = lookups.get(engine);
  return value ? { ...value } : null;
}
function missReason(before, now) {
  const [a, b] = [before, now].map(value => { try { return JSON.parse(value); } catch { return []; } });
  return a[1] !== b[1] ? 'settings' : a[2] !== b[2] ? 'path' : a[3] !== b[3] ? 'executable' : 'executable';
}
const revalidating = new Set();
// Checks the executable again without clearing the cache, so a send never waits for it.
function revalidate(engine, configured) {
  if (revalidating.has(engine)) return;
  revalidating.add(engine);
  discoverCli(engine, configured, true, { background: true }).catch(()=>{}).finally(()=>revalidating.delete(engine));
}
function stamp(file) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? [stat.mtimeMs,stat.size,stat.ino].join(':') : '';
  } catch { return ''; }
}

// Optional on-disk copy of the discovery results, so a restart does not have to run
// `<cli> --version` again before the first state can be shown. Only hosts that call
// setCliCacheFile() use it; a cached hit is re-checked in the background.
let diskPath = '';
let disk;
export function setCliCacheFile(file = '') {
  diskPath = typeof file === 'string' ? file : '';
  disk = undefined;
}
function readDisk() {
  if (disk) return disk;
  try { disk = JSON.parse(fs.readFileSync(diskPath,'utf8')); } catch { disk = null; }
  if (disk?.v !== 1 || !disk.engines || typeof disk.engines !== 'object' || Array.isArray(disk.engines)) {
    disk = { v: 1, engines: {} };
  }
  return disk;
}
function writeDisk(engine, entry) {
  if (!diskPath) return;
  const data = readDisk();
  if (entry) data.engines[engine] = entry; else if (data.engines[engine]) delete data.engines[engine]; else return;
  try {
    fs.mkdirSync(path.dirname(diskPath),{recursive:true});
    const tmp = `${diskPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, diskPath);
  } catch {}
}
function diskHit(engine, key, manual) {
  if (!diskPath) return null;
  const entry = readDisk().engines[engine];
  const info = entry?.info;
  if (entry?.key !== key || !info?.found || typeof info.resolvedPath !== 'string'
    || typeof info.version !== 'string' || !info.version || !entry.stamp) return null;
  // Reconstruct the launch target from current settings. Special discovery paths
  // (Store packages and editor extensions) require a fresh scan.
  const candidates = manual ? [resolveCliExecutable(manual,{skipWhere:true}).resolvedPath]
    : cliCandidates(commands[engine],true);
  for (const file of candidates) {
    if (!file) continue;
    const resolved = resolveFile(file);
    if (!resolved) continue;
    if (resolved.resolvedPath !== info.resolvedPath || resolved.runner !== info.runner || entry.stamp !== stamp(file)) return null;
    return { key, stamp: entry.stamp, info: {...resolved,manual,source:manual?'manual':'auto',version:info.version} };
  }
  return null;
}

async function* engineCandidates(engine, manual) {
  if (manual) yield resolveCliExecutable(manual,{skipWhere:true}).resolvedPath;
  const command = commands[engine];
  for (const file of cliCandidates(command,true)) yield file;
  if (engine !== 'codex' || !isWindows) return;
  const location = await new Promise(resolve=>{
    execFile(path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-Command','(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
      {windowsHide:true,timeout:4000},(err,out)=>resolve(err?'':out.trim()));
  });
  if (location) yield path.join(location,'app','resources','codex.exe');
  for (const editor of ['.vscode','.antigravity','.cursor']) {
    const root = path.join(os.homedir(),editor,'extensions');
    const names = await fs.promises.readdir(root).catch(()=>[]);
    for (const name of names.filter(n=>n.startsWith('openai.chatgpt-')).sort().reverse()) {
      yield path.join(root,name,'bin','windows-x86_64','codex.exe');
    }
  }
}

async function probeVersion(resolved,engine) {
  const {executable,argv,options,error} = prepareCliLaunch(resolved,{args:['--version'],timeoutMs:6500,maxBuffer:65536});
  if (error) return '';
  return new Promise(resolve=>{
    const child = execFile(executable,argv,options,(err,out,stderr)=>{
      const version = (out+'\n'+stderr).split(/\r?\n/).find(line=>/\b\d+\.\d+/.test(line));
      const identity = /claude/i.test(version) ? 'claude' : /codex/i.test(version) ? 'codex'
        : /antigravity|\bagy\b/i.test(version) ? 'antigravity' : null;
      resolve(err || (identity && identity !== engine) ? '' : summarizeCliVersion(version || ''));
    });
    child.stdin.end();
  });
}

export async function discoverCli(engine, configured='', refresh=false, { background = false } = {}) {
  if (!Object.hasOwn(commands,engine)) throw Error('Unknown CLI');
  const started = performance.now();
  const note = (source, reason) => { if (!background) lookups.set(engine, { source, ...(reason && { reason }), ms: Math.round(performance.now() - started) }); };
  const value = typeof configured === 'string' ? configured.trim() : '';
  const manual = value === commands[engine] ? '' : value;
  const key = JSON.stringify([engine,manual,process.env.PATH,stamp(manual)]);
  const saved = cache.get(engine);
  if (!refresh && saved?.key===key && saved.stamp===stamp(saved.info.resolvedPath)) { note('memory'); return saved.info; }
  if (pending.has(key)) {
    try { return await pending.get(key); } finally { note('pending'); }
  }
  const stored = !refresh && !saved && diskHit(engine,key,manual);
  if (stored) {
    cache.set(engine,stored);
    // Re-check quietly once startup is over; the result replaces both copies.
    setTimeout(()=>{
      if (cache.get(engine) === stored) revalidate(engine, configured);
    },4000).unref?.();
    note('disk');
    return stored.info;
  }
  // Why the cache could not answer, so a slow send can be traced to its cause.
  const reason = refresh ? 'refresh' : !saved ? 'first' : missReason(saved.key, key);
  if (!background) cache.delete(engine);
  const scan = (async()=>{
    const seen = new Set();
    let failed;
    let fallback = false;
    for await (const file of engineCandidates(engine,manual)) {
      const source = !manual ? 'auto' : fallback ? 'fallback' : 'manual';
      fallback = true;
      if (!file || seen.has(file)) continue;
      seen.add(file);
      const resolved = resolveFile(file);
      if (!resolved) continue;
      const version = await probeVersion(resolved,engine).catch(()=>'');
      const info = {...resolved,source,manual,version};
      if (!version) { failed ??= {...info,found:false,failed:true}; continue; }
      const entry = {key,stamp:stamp(file),info};
      cache.set(engine,entry);
      writeDisk(engine,entry);
      return info;
    }
    writeDisk(engine,null);
    if (background) cache.delete(engine);
    return failed || {found:false,resolvedPath:'',version:'',manual,source:manual?'fallback':'auto'};
  })();
  pending.set(key,scan);
  try { return await scan; } finally { pending.delete(key); note('scan', reason); }
}

export function resolveCliExecutable(cliPath, { skipWhere = false } = {}) {
  const command = (cliPath || '').trim();
  const missing = { found: false, resolvedPath: '', runner: 'direct' };
  if (!command || command.includes('\0')) return missing;
  if (path.isAbsolute(command) || command.includes('/') || (isWindows && /[\\:]/.test(command))) {
    return resolveFile(path.resolve(command)) || missing;
  }

  for (const candidate of cliCandidates(command, skipWhere)) {
    // npm installs an extensionless POSIX shim alongside its Windows .cmd shim.
    if (isWindows && !/\.(?:exe|com|cmd|bat|js|mjs|cjs)$/i.test(candidate)) continue;
    const resolved = resolveFile(candidate);
    if (resolved) return resolved;
  }
  return missing;
}

export async function scanLocalClis({includeVersion=true,providers=[]}={}) {
  return Promise.all(KNOWN_CLIS.map(async ({id,command,name,type,recommendedArgs,inputMode='stdin'})=>{
    const engine = command==='agy'?'antigravity':'claude';
    const configured = providers.find(p=>p.id===engine)?.cliPath;
    const resolved = includeVersion ? await discoverCli(engine,configured,true) : resolveCliExecutable(configured || command);
    return {id,name,command,type,version:'',...resolved,recommendedArgs,inputMode};
  }));
}

export function listAgyModels(cliPath = 'agy') {
  try {
    const result = spawnCli({ cliPath, args: ['models'], timeoutMs: 8000 });
    if (result.error || result.status !== 0) return [];
    return (result.stdout || '').split(/\r?\n/).flatMap((line) => {
      const match = line.match(/^([^\s]+)\t([^\t]+)$/);
      const displayName = match?.[2].trim();
      return displayName ? [{ slug: match[1], displayName }] : [];
    });
  } catch {
    return [];
  }
}

export function spawnCli({ cliPath, ...settings }) {
  const { found, resolvedPath, runner } = resolveCliExecutable(cliPath);
  if (!found) {
    return { status: null, stdout: '', stderr: '', error: new Error('未找到 CLI 可执行文件'), resolvedPath };
  }
  const launch = prepareCliLaunch({ resolvedPath, runner }, settings);
  if (launch.error) return { status: null, stdout: '', stderr: '', resolvedPath, error: launch.error };
  const { executable, argv, options } = launch;
  const { status, stdout, stderr, error } = spawnSync(executable, argv, options);
  return { status, stdout, stderr, error, resolvedPath };
}

export function prepareCliLaunch({ resolvedPath, runner }, { args, cwd, envOverrides, stdinText, timeoutMs, maxBuffer }) {
  const options = {
    cwd, env: mergeEnv(envOverrides), input: stdinText, encoding: 'utf8',
    windowsHide: true, timeout: timeoutMs,
  };
  if (maxBuffer !== undefined) options.maxBuffer = maxBuffer;
  let executable = resolvedPath;
  let argv = args;
  if (runner === 'node') {
    executable = process.execPath;
    if (process.versions.electron) options.env.ELECTRON_RUN_AS_NODE = '1';
    argv = [resolvedPath, ...args];
  } else if (runner === 'cmd') {
    executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    if (args.some((arg) => /[\r\n\0]/.test(arg))) {
      return {
        error: new Error('Windows 批处理参数不能包含换行或 NUL，请使用 stdin、{specFile} 或直接运行脚本入口'),
      };
    }
    // Keep quotes balanced when a batch shim forwards its arguments through %*.
    const command = [
      `"${resolvedPath}"`,
      ...args.map((arg) => `"${arg.replace(/(\\*)"/g, '$1$1""').replace(/\\+$/, '$&$&')}"`),
    ].join(' ').replace(/%/g, '%%cd:~,%');
    argv = ['/d', '/e:on', '/v:off', '/s', '/c', `"${command}"`];
    options.windowsVerbatimArguments = true;
  }
  return { executable, argv, options };
}
