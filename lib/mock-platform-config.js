'use strict';

const path = require('node:path');
const fs = require('node:fs');

const DEFAULT_LIMITS = Object.freeze({ maxClients: 20, maxBufferedBytes: 4 * 1024 * 1024, maxFrameBytes: 1024 * 1024, maxPendingHooks: 100, sessionTtlMs: 60_000 });
const HARD_LIMITS = Object.freeze({ maxClients: 1000, maxBufferedBytes: 64 * 1024 * 1024, maxFrameBytes: 16 * 1024 * 1024, maxPendingHooks: 10_000, sessionTtlMs: 24 * 60 * 60 * 1000 });
function issue(pathname, message) { return { path: pathname, message }; }
function plain(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function positiveInteger(value, maximum) { return Number.isInteger(value) && value > 0 && value <= maximum; }
function loopback(host) { return ['127.0.0.1', 'localhost', '::1'].includes(host); }

function validateManifest(input) {
  const issues = [];
  if (!plain(input)) return { valid: false, issues: [issue('', 'Manifest must be an object.')] };
  const controlHost = input.control?.host || '127.0.0.1'; const controlPort = Number(input.control?.port ?? 8897);
  if (!loopback(controlHost) && input.control?.allowRemote !== true) issues.push(issue('/control/host', 'Non-loopback control binding requires allowRemote=true.'));
  if (!Number.isInteger(controlPort) || controlPort < 0 || controlPort > 65535) issues.push(issue('/control/port', 'Control port must be between 0 and 65535.'));
  if (!Array.isArray(input.projects) || !input.projects.length) issues.push(issue('/projects', 'At least one project is required.'));
  const ids = new Set(); const ports = new Set();
  for (const [index, project] of (input.projects || []).entries()) {
    const base = `/projects/${index}`;
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(project?.id || '') || ids.has(project.id)) issues.push(issue(`${base}/id`, 'Project id must be unique and use lowercase letters, digits and hyphens.'));
    ids.add(project?.id);
    if (project?.driver?.type !== 'websocket-server') issues.push(issue(`${base}/driver/type`, 'Only websocket-server is currently supported.'));
    const host = project?.driver?.host || '127.0.0.1';
    if (!loopback(host) && project?.driver?.allowRemote !== true) issues.push(issue(`${base}/driver/host`, 'Non-loopback binding requires allowRemote=true.'));
    const port = Number(project?.driver?.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535 || ports.has(`${host}:${port}`)) issues.push(issue(`${base}/driver/port`, 'Driver port must be unique and between 0 and 65535.'));
    ports.add(`${host}:${port}`);
    const paths = project?.driver?.paths;
    if (!Array.isArray(paths) || !paths.length || new Set(paths).size !== paths.length || paths.some((value) => typeof value !== 'string' || !value.startsWith('/'))) issues.push(issue(`${base}/driver/paths`, 'Driver paths must be unique absolute paths.'));
    const limits = { ...DEFAULT_LIMITS, ...(project?.driver?.limits || {}) };
    for (const [name, maximum] of Object.entries(HARD_LIMITS)) if (!positiveInteger(limits[name], maximum)) issues.push(issue(`${base}/driver/limits/${name}`, `${name} must be a positive integer no greater than ${maximum}.`));
    if (!['simple', 'module'].includes(project?.logic?.type)) issues.push(issue(`${base}/logic/type`, 'Logic type must be simple or module.'));
    if (project?.logic?.type === 'module' && typeof project.logic.entry !== 'string') issues.push(issue(`${base}/logic/entry`, 'Module logic requires an entry path.'));
    for (const [jobIndex, job] of (project?.logic?.jobs || []).entries()) {
      if (!positiveInteger(Number(job.intervalMs), 24 * 60 * 60 * 1000)) issues.push(issue(`${base}/logic/jobs/${jobIndex}/intervalMs`, 'intervalMs must be between 1 and 86400000.'));
      if (!positiveInteger(Number(job.maxCatchUpTicks || 1), 100)) issues.push(issue(`${base}/logic/jobs/${jobIndex}/maxCatchUpTicks`, 'maxCatchUpTicks must be between 1 and 100.'));
    }
  }
  return { valid: issues.length === 0, issues };
}

function normalizeManifest(input, baseDir = process.cwd()) {
  const validation = validateManifest(input);
  if (!validation.valid) { const error = new Error('Mock Platform manifest is invalid.'); error.code = 'MOCK_PLATFORM_CONFIG_INVALID'; error.issues = validation.issues; throw error; }
  return {
    control: { host: '127.0.0.1', port: 8897, ...input.control },
    projects: input.projects.map((project) => ({
      autostart: true, ...project,
      driver: { host: '127.0.0.1', ...project.driver, limits: { ...DEFAULT_LIMITS, ...(project.driver.limits || {}) } },
      logic: project.logic.type === 'module' ? { ...project.logic, entry: path.resolve(baseDir, project.logic.entry) } : structuredClone(project.logic),
      fixtures: Object.fromEntries(Object.entries(project.fixtures || {}).map(([name, filename]) => [name, path.resolve(baseDir, filename)]))
    }))
  };
}

function loadManifest(filename) { const absolute = path.resolve(filename); return normalizeManifest(JSON.parse(fs.readFileSync(absolute, 'utf8')), path.dirname(absolute)); }
module.exports = { DEFAULT_LIMITS, HARD_LIMITS, loadManifest, normalizeManifest, validateManifest };
