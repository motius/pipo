/**
 * Surgical Code Editing & Codebase Search Tools (`edit_file`, `search_files`).
 *
 * Designed to match the security invariants of `read_file` / `write_file`:
 * - Site git internal refusal (`siteGitRefusal` / `routedGitRefusal`)
 * - Secret path & inode refusal (`secretRead` / `secretListRefusal` / `isSecretInode`)
 * - Exec-on-write authority escalation (`execOnWrite` / `siteProjectExecOnWrite`)
 * - Hardlink-safe atomic writes (`nlink > 1`)
 */

import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  chmodSync,
  constants as fsConstants,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ToolDefinition } from './registry.ts';
import { isNoLocalTools, LOCAL_DISABLED_MSG, getDefaultCwd } from './local-tools-guard.ts';
import { autoTargetForCapability, routeToSidecar } from './sidecar-route.ts';
import { siteProjectExecOnWrite } from '../../sites/project-exec-paths.ts';
import {
  execOnWrite,
  getSiteProjectsDir,
  isSecretInode,
  policyHome,
  relativeBases,
  routedGitRefusal,
  scanForDaemonSecrets,
  secretInodeRefusal,
  secretListRefusal,
  secretRead,
  secretReadRefusal,
  secretRefusalTextFor,
  secretScanRefusal,
  siteGitRefusal,
} from './file-path-policy.ts';
import { forCard } from '../../util/card-text.ts';

const MAX_EDIT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SEARCH_FILE_BYTES = 512 * 1024;
const MAX_SEARCH_FILES_SCANNED = 2000;
const MAX_SEARCH_DEPTH = 10;
const IGNORED_SEARCH_DIRS = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  '.next',
  '.turbo',
  'coverage',
]);

function siteGitRefusalFor(params: Record<string, unknown>): string | null {
  const path = String(params.path ?? '');
  return siteGitRefusal(path, relativeBases())
    ?? (params.target || autoTargetForCapability('filesystem') ? routedGitRefusal(path) : null);
}

function freezePath(params: Record<string, unknown>): Record<string, unknown> {
  const path = params.path;
  if (typeof path !== 'string' || !path || isAbsolute(path)) return params;
  if (params.target || autoTargetForCapability('filesystem')) return params;
  return { ...params, path: resolve(getDefaultCwd() || policyHome(), path) };
}

function siteProjectHit(requested: unknown): { kind: string; path: string; lands?: string } | null {
  if (!getSiteProjectsDir()) return null;
  const spelled = String(requested ?? '');
  if (!spelled) return null;
  const candidates = isAbsolute(spelled) ? [spelled] : relativeBases().map((base) => resolve(base, spelled));
  for (const candidate of candidates) {
    const hit = siteProjectExecOnWrite(candidate);
    if (hit) return { ...hit, path: candidate };
  }
  return null;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function applySurgicalPatch(
  content: string,
  rawOld: string,
  rawNew: string,
  replaceAll: boolean,
): { ok: true; updated: string; line: number; replacements: number } | { ok: false; error: string } {
  if (!rawOld) {
    return { ok: false, error: 'Error: `old_text` must be a non-empty string.' };
  }
  if (rawOld === rawNew) {
    return { ok: false, error: 'Error: `old_text` and `new_text` are identical; no changes needed.' };
  }

  let oldText = rawOld;
  let newText = rawNew;
  let count = countOccurrences(content, oldText);

  // Ergonomic CRLF fallback for Windows files when caller passes LF snippets.
  if (count === 0 && content.includes('\r\n') && !oldText.includes('\r\n') && oldText.includes('\n')) {
    const crlfOld = oldText.replace(/\n/g, '\r\n');
    const crlfCount = countOccurrences(content, crlfOld);
    if (crlfCount > 0) {
      oldText = crlfOld;
      newText = newText.replace(/(?<!\r)\n/g, '\r\n');
      count = crlfCount;
    }
  }

  if (count === 0) {
    return {
      ok: false,
      error: 'Error: `old_text` was not found in the file. Read the target lines first to match exact indentation and text.',
    };
  }
  if (count > 1 && !replaceAll) {
    return {
      ok: false,
      error: `Error: \`old_text\` matched ${count} times. Include more surrounding lines for a unique match, or set replace_all: true.`,
    };
  }

  const firstIdx = content.indexOf(oldText);
  const line = content.slice(0, firstIdx).split('\n').length;
  const updated = replaceAll
    ? content.split(oldText).join(newText)
    : content.slice(0, firstIdx) + newText + content.slice(firstIdx + oldText.length);

  return { ok: true, updated, line, replacements: replaceAll ? count : 1 };
}

export const editFileTool: ToolDefinition = {
  name: 'edit_file',
  description:
    'Surgically edit an existing file by replacing an exact text snippet (`old_text` -> `new_text`) without rewriting the whole file. Fails if `old_text` is missing or ambiguous (unless `replace_all: true`).',
  category: 'file-ops',
  parameters: {
    path: {
      type: 'string',
      description: 'The absolute or relative path to the file to edit',
      required: true,
    },
    old_text: {
      type: 'string',
      description: 'Exact existing text snippet to replace (must match uniquely unless replace_all is true)',
      required: true,
    },
    new_text: {
      type: 'string',
      description: 'Replacement text (use empty string "" to delete old_text)',
      required: true,
    },
    replace_all: {
      type: 'boolean',
      description: 'If true, replace all occurrences of old_text (default: false)',
      required: false,
    },
    target: {
      type: 'string',
      description: 'Sidecar name or ID to edit on a remote machine (omit for local)',
      required: false,
    },
  },
  authorityGate: (params) => {
    const hit = execOnWrite(params.path) ?? siteProjectHit(params.path);
    if (!hit) return null;
    const routedTo = params.target || autoTargetForCapability('filesystem');
    const shown = routedTo
      ? `${String(params.path)} on ${String(routedTo)}`
      : hit.lands ? `${hit.path} (lands on ${hit.lands})` : hit.path;
    return {
      actionCategory: 'execute_command',
      confirm: 'above_level',
      intent: `Edit a file that can run as code (${hit.kind}): ${forCard(shown)}`,
    };
  },
  freezeArguments: freezePath,
  execute: async (params) => {
    const gitRefused = siteGitRefusalFor(params);
    if (gitRefused) return gitRefused;
    const secretRefused = secretReadRefusal(params.path, { bases: relativeBases() });
    if (secretRefused) return secretRefused;

    const oldText = String(params.old_text ?? '');
    const newText = String(params.new_text ?? '');
    const replaceAll = params.replace_all === true;

    const target = (params.target as string | undefined) || autoTargetForCapability('filesystem');
    if (target) {
      const readRes = await routeToSidecar(target, 'read_file', { path: params.path }, 'filesystem');
      const current = typeof readRes === 'string' ? readRes : JSON.stringify(readRes);
      if (current.startsWith('Error:') || current.startsWith('Refused')) {
        return current;
      }
      const patched = applySurgicalPatch(current, oldText, newText, replaceAll);
      if (!patched.ok) return patched.error;
      await routeToSidecar(target, 'write_file', { path: params.path, content: patched.updated }, 'filesystem');
      return `Edited ${String(params.path)} on ${target} at line ${patched.line} (${patched.replacements} replacement(s)).`;
    }

    if (isNoLocalTools()) return LOCAL_DISABLED_MSG;

    const baseCwd = getDefaultCwd() || policyHome();
    const filePath = resolve(baseCwd, String(params.path ?? ''));
    if (!existsSync(filePath)) {
      return `Error: File not found: ${filePath}`;
    }

    let fd: number;
    try {
      fd = openSync(filePath, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK | fsConstants.O_NOCTTY);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      return `Error: Cannot open ${filePath}: ${code ?? 'open failed'}`;
    }

    let content: string;
    let st: ReturnType<typeof fstatSync>;
    try {
      st = fstatSync(fd);
      if (!st.isFile()) return `Error: Not a regular file: ${filePath}`;
      if (st.ino && isSecretInode(st.dev, st.ino)) return secretInodeRefusal(params.path);
      if (Number(st.size) > MAX_EDIT_FILE_BYTES) {
        return `Error: File exceeds ${MAX_EDIT_FILE_BYTES} bytes limit for edit_file; use a targeted script instead.`;
      }
      content = readFileSync(fd, 'utf-8');
    } finally {
      closeSync(fd);
    }

    const verdict = secretRead(params.path, { bases: relativeBases() });
    if (verdict && !verdict.scanOnly) return secretRefusalTextFor(params.path, verdict);
    if (verdict?.scanOnly) {
      const secretName = scanForDaemonSecrets(content);
      if (secretName) return secretScanRefusal(params.path, secretName);
    }

    const patched = applySurgicalPatch(content, oldText, newText, replaceAll);
    if (!patched.ok) return patched.error;

    if (Number(st.nlink) > 1) {
      const dest = realpathSync(filePath);
      const temp = join(dirname(dest), `.${randomUUID()}.pipo-edit.tmp`);
      try {
        writeFileSync(temp, patched.updated, { encoding: 'utf-8', flag: 'wx', mode: 0o600 });
        chmodSync(temp, Number(st.mode) & 0o777);
        renameSync(temp, dest);
      } finally {
        rmSync(temp, { force: true });
      }
    } else {
      writeFileSync(filePath, patched.updated, 'utf-8');
    }

    return `Edited ${filePath} at line ${patched.line} (${patched.replacements} replacement(s), ${patched.updated.length} bytes).`;
  },
};

export const searchFilesTool: ToolDefinition = {
  name: 'search_files',
  description:
    'Search text or regex patterns across files in a directory tree (skips node_modules, .git, build artifacts, and secret files). Returns matching file:line snippets.',
  category: 'file-ops',
  parameters: {
    path: {
      type: 'string',
      description: 'Directory path to search inside',
      required: true,
    },
    query: {
      type: 'string',
      description: 'Text substring or regular expression to search for',
      required: true,
    },
    regex: {
      type: 'boolean',
      description: 'Treat query as a case-insensitive RegExp (default: false, plain case-insensitive substring)',
      required: false,
    },
    file_pattern: {
      type: 'string',
      description: 'Optional substring/extension filter on relative file path (e.g. ".ts", "package.json")',
      required: false,
    },
    max_results: {
      type: 'number',
      description: 'Maximum matching lines to return (default: 40, max: 100)',
      required: false,
    },
  },
  freezeArguments: freezePath,
  execute: async (params) => {
    const gitRefused = siteGitRefusalFor(params);
    if (gitRefused) return gitRefused;
    const secretListed = secretListRefusal(params.path, { bases: relativeBases() });
    if (secretListed) return secretListed;
    if (isNoLocalTools()) return LOCAL_DISABLED_MSG;

    const query = String(params.query ?? '');
    if (!query) return 'Error: `query` parameter is required and cannot be empty.';

    const useRegex = params.regex === true;
    let matcher: RegExp | null = null;
    if (useRegex) {
      try {
        matcher = new RegExp(query, 'i');
      } catch (err) {
        return `Error: Invalid regex pattern "${query}": ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    const queryLower = query.toLowerCase();
    const fileFilter = typeof params.file_pattern === 'string' ? params.file_pattern.toLowerCase().trim() : '';
    const maxResults = Math.min(100, Math.max(1, Number(params.max_results ?? 40) || 40));

    const baseCwd = getDefaultCwd() || policyHome();
    const rootDir = resolve(baseCwd, String(params.path ?? ''));
    if (!existsSync(rootDir)) return `Error: Directory not found: ${rootDir}`;
    let rootStat: ReturnType<typeof statSync>;
    try {
      rootStat = statSync(rootDir);
    } catch (err) {
      return `Error: Cannot access ${rootDir}: ${err instanceof Error ? err.message : String(err)}`;
    }
    if (!rootStat.isDirectory()) return `Error: Path is not a directory: ${rootDir}`;

    const matches: string[] = [];
    let filesScanned = 0;

    const walk = (dir: string, depth: number) => {
      if (depth > MAX_SEARCH_DEPTH || matches.length >= maxResults || filesScanned >= MAX_SEARCH_FILES_SCANNED) return;
      let entries: string[];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (matches.length >= maxResults || filesScanned >= MAX_SEARCH_FILES_SCANNED) break;
        const full = join(dir, entry);
        let st: ReturnType<typeof statSync>;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) {
          if (!IGNORED_SEARCH_DIRS.has(entry)) {
            walk(full, depth + 1);
          }
          continue;
        }
        if (!st.isFile() || Number(st.size) > MAX_SEARCH_FILE_BYTES) continue;

        const rel = relative(rootDir, full).replace(/\\/g, '/');
        if (fileFilter && !rel.toLowerCase().includes(fileFilter)) continue;

        // Enforce file-path secret policy before reading bytes.
        const secretHit = secretRead(full, { bases: relativeBases() });
        if (secretHit && !secretHit.scanOnly) continue;
        if (st.ino && isSecretInode(st.dev, st.ino)) continue;

        filesScanned += 1;
        let text: string;
        try {
          const buf = readFileSync(full);
          if (buf.includes(0)) continue; // skip binary files
          text = buf.toString('utf-8');
        } catch {
          continue;
        }

        if (secretHit?.scanOnly && scanForDaemonSecrets(text)) continue;

        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          const hit = matcher ? matcher.test(line) : line.toLowerCase().includes(queryLower);
          if (hit) {
            const snippet = line.trim().slice(0, 220);
            matches.push(`${rel}:${i + 1} | ${snippet}`);
            if (matches.length >= maxResults) break;
          }
        }
      }
    };

    walk(rootDir, 0);
    if (matches.length === 0) {
      return `No matches found for "${query}" across ${filesScanned} scanned file(s) in ${rootDir}.`;
    }
    const cappedNote = matches.length >= maxResults ? ` (capped at ${maxResults})` : '';
    return `Found ${matches.length} match(es) across ${filesScanned} file(s)${cappedNote}:\n${matches.join('\n')}`;
  },
};
