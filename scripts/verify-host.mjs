import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SourceTextModule } from 'node:vm';
import { checkRelease, resources, version } from './host-manifest.mjs';

const entry = 'scripts/run.mjs';
const requiredSkills = Object.keys(resources);
const pin = /^((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*)@((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})$/;

// Read the subset authored here: two-space mappings, strings and inline lists.
// Reject ambiguous or unsupported syntax instead of searching the Markdown body.
function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error('missing or unclosed frontmatter');
  if (!text.slice(match[0].length).trim()) throw new Error('missing instruction body');
  const fields = Object.create(null);
  const parents = [fields];
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const field = /^( *)([\w-]+):(?: +(.*))?$/.exec(line);
    if (!field) throw new Error('unsupported frontmatter line');
    const [, spaces, key, raw = ''] = field;
    const depth = spaces.length / 2;
    const parent = parents[depth];
    if (!parent || Object.hasOwn(parent, key)) throw new Error('invalid nesting or duplicate field ' + key);
    parents.length = depth + 1;
    const value = raw.trim();
    if (!value) {
      parent[key] = Object.create(null);
      parents.push(parent[key]);
    } else if (value.startsWith('[') && value.endsWith(']')) {
      const items = value.slice(1, -1).trim();
      parent[key] = items ? items.split(',').map(item => scalar(item.trim(), key)) : [];
    } else {
      parent[key] = scalar(value, key);
    }
  }
  return fields;
}

function scalar(value, key) {
  if (value.startsWith('"')) return JSON.parse(value);
  if (/^'[^']*'$/.test(value)) return value.slice(1, -1);
  if (!value || /^[\[\]{}'#!&*|>@]|:\s|\s#|^(?:null|~|true|false|[-+]?\d+(?:\.\d+)?)$/i.test(value)) {
    throw new Error('expected a string in ' + key);
  }
  return value;
}

function checkMetadata(text, name, dependencies, errors) {
  const { name: slug, description, tags, metadata } = frontmatter(text);
  if (slug !== name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    errors.push('SKILL.md name must be a lowercase slug matching the directory ' + name);
  }
  if (typeof description !== 'string' || !description.trim()) errors.push('SKILL.md needs a description');
  const strings = items => Array.isArray(items) && items.every(item => typeof item === 'string' && item.trim());
  if (tags !== undefined && !strings(tags)) errors.push('SKILL.md tags must be a list of strings');
  const requires = metadata?.clawdbot?.requires;
  if (!strings(requires?.bins) || !requires.bins.includes('node')) {
    errors.push('SKILL.md metadata.clawdbot.requires.bins must include node');
  }
  if (!strings(requires?.packages)) throw new Error('metadata.clawdbot.requires.packages must be a list of pins');
  const packages = new Set();
  for (const spec of requires.packages) {
    const match = pin.exec(spec);
    if (!match) {
      errors.push('SKILL.md requires.packages needs an exact package@x.y.z pin for ' + spec);
      continue;
    }
    const [, pkg, version] = match;
    if (dependencies?.[pkg] !== version) errors.push(spec + ' does not match package.json dependencies');
    if (packages.has(pkg)) errors.push('duplicate requires.packages entry for ' + pkg);
    packages.add(pkg);
  }
  return packages;
}

function imports(source) {
  // V8 parses ESM, including side-effect imports and re-exports. Never link or evaluate it.
  const specs = new Set(new SourceTextModule(source).dependencySpecifiers);
  // V8 excludes dynamic imports from dependencySpecifiers.
  const trivia = /^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n\u2028\u2029]*)*/;
  for (const token of source.matchAll(/\bimport\b/g)) {
    const tail = source.slice(token.index + token[0].length).replace(trivia, '');
    if (!tail.startsWith('(')) continue;
    // A reserved word in place of import breaks a real call, but still parses
    // in a comment, string, regular expression or method name.
    try {
      new SourceTextModule(source.slice(0, token.index) + 'enum' + source.slice(token.index + token[0].length));
      continue;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    const args = tail.slice(1).replace(trivia, '');
    const literal = /^(['"\x60])([^'"\\\x60]+)\1/.exec(args);
    if (!literal || literal[2].includes('${') || !/^[,)]/.test(args.slice(literal[0].length).replace(trivia, ''))) {
      throw new Error('dynamic import requires a literal path');
    }
    specs.add(literal[2]);
  }
  return specs;
}

function checkModule(dir, path, files, packages, errors) {
  const file = join(dir, path);
  let specs;
  try {
    specs = imports(readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(path + ' syntax or import error: ' + error.message);
    return;
  }
  for (const spec of specs) {
    if (isBuiltin(spec)) continue;
    if (/^\.\.?\//.test(spec)) {
      let target;
      try {
        target = fileURLToPath(new URL(spec, pathToFileURL(file)));
      } catch {
        errors.push(path + ' invalid relative import ' + spec);
        continue;
      }
      if (!target.startsWith(dir + sep)) errors.push(path + ' import escapes skill folder: ' + spec);
      else if (!files.has(relative(dir, target).split(sep).join('/'))) errors.push(path + ' missing import ' + spec);
      else if (path.startsWith('scripts/') && !target.startsWith(join(dir, 'scripts') + sep)) {
        errors.push(path + ' import unavailable in a scripts-only copy: ' + spec);
      }
    } else if (packages) {
      const pkg = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
      if (!packages.has(pkg)) errors.push(path + ' import not declared in requires.packages: ' + spec);
    }
  }
}

function indexFiles(dir, { maxFileBytes = 2_000_000, maxSkillBytes = 5_000_000 }, errors) {
  // Index regular files only. A symlink must never let a check read outside this folder.
  const files = new Map();
  let total = 0;
  let references = 0;
  for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    const file = join(item.parentPath, item.name);
    const path = relative(dir, file).split(sep).join('/');
    if (!item.isFile()) {
      errors.push(path + ' is a symlink or non-regular file');
      continue;
    }
    const { size, mode } = lstatSync(file);
    total += size;
    let limit = maxFileBytes;
    if (path === 'SKILL.md') limit = Math.min(limit, 1_000_000);
    if (path.startsWith('references/')) {
      references++;
      limit = Math.min(limit, 100_000);
    }
    if (size > limit) errors.push(path + ' exceeds ' + limit + ' bytes (' + size + ')');
    files.set(path, { mode, bytes: size, oversized: size > limit });
  }
  if (total > maxSkillBytes) errors.push('skill total exceeds ' + maxSkillBytes + ' bytes (' + total + ')');
  if (references > 30) errors.push('skill exceeds 30 references');
  return files;
}

function checkSkill(dir, name, manifest, limits, errors) {
  const engine = manifest.engines?.node;
  const minimum = typeof engine === 'string' && /^>=\s*(\d+)(?:\.\d+){0,2}$/.exec(engine);
  if (!minimum || Number(minimum[1]) < 22) errors.push('package.json engines.node must declare >=22 or higher');

  const files = indexFiles(dir, limits, errors);
  if (!files.has(entry)) errors.push('missing ' + entry);
  else if (!(files.get(entry).mode & 0o100)) errors.push(entry + ' must be executable by its owner');

  if (name === 'biq-quote-check') {
    const fixture = 'scripts/quotes.json';
    if (!files.has(fixture)) errors.push('missing ' + fixture);
    else if (!files.get(fixture).oversized) {
      try {
        const { catalog, challenges, capturedAt } = JSON.parse(readFileSync(join(dir, fixture), 'utf8'));
        if (!Number.isFinite(Date.parse(capturedAt)) || !['brief', 'calendar', 'macro'].every(id =>
          catalog?.data?.some(row => row.id === id) && challenges?.[id]?.accepts?.length)) {
          errors.push(fixture + ' needs a dated catalog and all three challenges');
        }
      } catch {
        errors.push('invalid ' + fixture);
      }
    }
  }

  let packages;
  if (!files.has('SKILL.md')) errors.push('missing SKILL.md');
  else if (!files.get('SKILL.md').oversized) {
    try {
      packages = checkMetadata(readFileSync(join(dir, 'SKILL.md'), 'utf8'), name, manifest.dependencies, errors);
    } catch (error) {
      errors.push('SKILL.md: ' + error.message);
    }
  }
  for (const [path, info] of files) {
    if (path.endsWith('.mjs') && !info.oversized) checkModule(dir, path, files, packages, errors);
  }
  return files;
}

// Compare a local export to the repository without executing or printing its contents.
// Bankr can provision packages elsewhere and need not preserve executable bits.
function compareInstalled(source, installed, files, limits, errors) {
  if (!lstatSync(installed).isDirectory()) throw new Error('installed folder must be a real directory');
  const copy = indexFiles(installed, limits, errors);
  const required = path => path === 'SKILL.md' || path.startsWith('scripts/');
  for (const [path, info] of files) {
    if (!required(path)) continue;
    const local = copy.get(path);
    if (!local) errors.push('incomplete import, missing ' + path);
    else if (!info.oversized && !local.oversized &&
      !readFileSync(join(source, path)).equals(readFileSync(join(installed, path)))) {
      errors.push('installed content differs: ' + path);
    }
  }
  for (const path of copy.keys()) {
    if (required(path) && !files.has(path)) errors.push('unexpected installed file: ' + path);
  }
}

export function verifyHost(root, limits = {}, installed) {
  const skills = resolve(root, 'skills');
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  if (!lstatSync(skills).isDirectory()) throw new Error('skills must be a directory');
  const entries = readdirSync(skills, { withFileTypes: true }).filter(item =>
    (item.isDirectory() || item.isSymbolicLink()) && (!installed || item.name === basename(installed)));
  if (installed && !entries.length) throw new Error('expected an installed folder named after one of this repository’s skills');
  if (!installed) {
    for (const name of requiredSkills) {
      if (!entries.some(item => item.name === name)) entries.push({ name, missing: true });
    }
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name)).map(({ name, missing }) => {
    if (missing) return { name, errors: ['missing required skill folder'] };
    const errors = [];
    const dir = join(skills, name);
    try {
      if (!lstatSync(dir).isDirectory()) throw new Error('skill folder must not be a symlink');
      const files = checkSkill(dir, name, manifest, limits, errors);
      checkRelease(root, dir, name, files, errors);
      if (installed) compareInstalled(dir, installed, files, limits, errors);
      const bytes = [...files.values()].reduce((n, item) => n + item.bytes, 0);
      return { name, errors, files: files.size, bytes };
    } catch (error) {
      errors.push(error.message);
    }
    return { name, errors };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--installed' || !args[1])) {
      throw new Error('Use npm run verify:host [-- --installed PATH/biq-skill-name]');
    }
    const installed = args.length ? resolve(args[1]) : undefined;
    for (const { name, errors, files, bytes } of verifyHost(process.cwd(), {}, installed)) {
      const footprint = files ? ' | source ' + files + ' files, ' + bytes + ' bytes | ' + version : '';
      console.log((errors.length ? 'FAIL ' : 'PASS ') + name + footprint + (installed ? ' | installed copy' : ''));
      for (const error of errors) console.log('  - ' + error);
      if (errors.length) process.exitCode = 1;
    }
  } catch (error) {
    console.error('FAIL host preflight: ' + error.message);
    process.exitCode = 1;
  }
}
