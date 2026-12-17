import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileTool } from './builtin.ts';
import { editFileTool, searchFilesTool } from './code-tools.ts';
import { setDefaultCwd, setNoLocalTools } from './local-tools-guard.ts';
import { setPolicyHome } from './file-path-policy.ts';

describe('code-tools & read_file slicing', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'pipo-code-tools-'));
    setPolicyHome(root);
    setDefaultCwd(root);
    setNoLocalTools(false);
  });

  afterEach(() => {
    setDefaultCwd(null);
    setPolicyHome(null);
    rmSync(root, { recursive: true, force: true });
  });

  test('read_file preserves raw output by default and slices cleanly with line numbers when requested', async () => {
    const file = join(root, 'sample.ts');
    writeFileSync(file, 'line one\nline two\nline three\nline four\n', 'utf-8');

    const raw = await readFileTool.execute({ path: file });
    expect(raw).toBe('line one\nline two\nline three\nline four\n');

    const sliced = await readFileTool.execute({ path: file, start_line: 2, end_line: 3 });
    expect(sliced).toContain('[Lines 2-3 of 5]');
    expect(sliced).toContain('2 | line two');
    expect(sliced).toContain('3 | line three');
    expect(sliced).not.toContain('line four');
  });

  test('edit_file patches uniquely, rejects missing/ambiguous targets, and preserves CRLF', async () => {
    const file = join(root, 'app.ts');
    writeFileSync(file, 'const a = 1;\r\nconst b = 2;\r\nconst dup = 0;\r\nconst dup = 0;\r\n', 'utf-8');

    const ok = String(await editFileTool.execute({
      path: file,
      old_text: 'const a = 1;\nconst b = 2;',
      new_text: 'const a = 10;\nconst b = 20;',
    }));
    expect(ok).toContain('at line 1');
    expect(readFileSync(file, 'utf-8')).toBe('const a = 10;\r\nconst b = 20;\r\nconst dup = 0;\r\nconst dup = 0;\r\n');

    const missing = String(await editFileTool.execute({
      path: file,
      old_text: 'nonexistent',
      new_text: 'x',
    }));
    expect(missing).toContain('not found');

    const ambiguous = String(await editFileTool.execute({
      path: file,
      old_text: 'const dup = 0;',
      new_text: 'const dup = 1;',
    }));
    expect(ambiguous).toContain('matched 2 times');

    const all = String(await editFileTool.execute({
      path: file,
      old_text: 'const dup = 0;',
      new_text: 'const dup = 1;',
      replace_all: true,
    }));
    expect(all).toContain('2 replacement(s)');
    expect(readFileSync(file, 'utf-8')).toBe('const a = 10;\r\nconst b = 20;\r\nconst dup = 1;\r\nconst dup = 1;\r\n');
  });

  test('edit_file escalates execOnWrite paths in authorityGate', () => {
    const rcGate = editFileTool.authorityGate!({ path: join(root, '.bashrc'), old_text: 'a', new_text: 'b' });
    expect(rcGate?.actionCategory).toBe('execute_command');
    expect(rcGate?.confirm).toBe('above_level');

    const normalGate = editFileTool.authorityGate!({ path: join(root, 'notes.md'), old_text: 'a', new_text: 'b' });
    expect(normalGate).toBeNull();
  });

  test('search_files finds matches, respects filters, and skips node_modules and .git', async () => {
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(join(root, '.git'), { recursive: true });

    writeFileSync(join(root, 'src', 'index.ts'), 'export function helloWorld() {\n  return "ok";\n}\n');
    writeFileSync(join(root, 'src', 'readme.md'), 'helloWorld documentation\n');
    writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), 'helloWorld in deps\n');
    writeFileSync(join(root, '.git', 'config'), 'helloWorld in git\n');

    const allMatches = String(await searchFilesTool.execute({ path: root, query: 'helloWorld' }));
    expect(allMatches).toContain('src/index.ts:1');
    expect(allMatches).toContain('src/readme.md:1');
    expect(allMatches).not.toContain('node_modules');
    expect(allMatches).not.toContain('.git');

    const tsOnly = String(await searchFilesTool.execute({ path: root, query: 'helloWorld', file_pattern: '.ts' }));
    expect(tsOnly).toContain('src/index.ts:1');
    expect(tsOnly).not.toContain('readme.md');
  });
});
