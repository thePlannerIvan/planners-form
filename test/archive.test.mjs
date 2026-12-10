import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdtemp, mkdir, writeFile, readFile, readdir, lstat, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { extractTar, extractTarGz, isSensitiveArchivePath } from '../lib/archive.js';
import { forAllAsync, gen } from './property.mjs';

function makeTarHeader({ name, size = 0, typeflag = '0', mode = 0o644, prefix = '', linkname = '' }) {
  const buf = Buffer.alloc(512, 0);
  buf.write(name, 0, 100, 'utf8');
  buf.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
  buf.write('0000000\0', 108, 8, 'ascii');
  buf.write('0000000\0', 116, 8, 'ascii');
  buf.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  buf.write('00000000000\0', 136, 12, 'ascii');
  buf.fill(0x20, 148, 156);
  buf[156] = typeof typeflag === 'string' ? (typeflag.length ? typeflag.charCodeAt(0) : 0) : typeflag;
  buf.write(linkname, 157, 100, 'utf8');
  buf.write('ustar\0', 257, 6, 'ascii');
  buf.write('00', 263, 2, 'ascii');
  buf.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += buf[i];
  buf.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return buf;
}

function makePaxPayload(records) {
  const chunks = [];
  for (const [key, value] of Object.entries(records)) {
    const rest = Buffer.from(` ${key}=${value}\n`, 'utf8');
    let len = rest.length + 1;
    while (true) {
      const candidate = Buffer.byteLength(String(len), 'ascii') + rest.length;
      if (candidate === len) break;
      len = candidate;
    }
    chunks.push(Buffer.concat([Buffer.from(String(len), 'ascii'), rest]));
  }
  return Buffer.concat(chunks);
}

function pad512(buf) {
  const rem = buf.length % 512;
  return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(512 - rem, 0)]);
}

function buildTar(entries) {
  const parts = [];
  for (const entry of entries) {
    const body = entry.data ? (Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)) : Buffer.alloc(0);
    const declaredSize = entry.declaredSize ?? body.length;
    parts.push(makeTarHeader({
      name: entry.name,
      size: declaredSize,
      typeflag: entry.typeflag ?? '0',
      mode: entry.mode ?? 0o644,
      prefix: entry.prefix ?? '',
      linkname: entry.linkname ?? '',
    }));
    if (body.length > 0) parts.push(pad512(body));
  }
  parts.push(Buffer.alloc(1024, 0));
  return Buffer.concat(parts);
}

async function listFilesRecursive(root, base = '') {
  const out = new Map();
  const entries = await readdir(join(root, base), { withFileTypes: true });
  for (const entry of entries) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = join(root, rel);
    if (entry.isDirectory()) {
      const sub = await listFilesRecursive(root, rel);
      for (const [k, v] of sub) out.set(k, v);
    } else {
      out.set(rel, await readFile(full));
    }
  }
  return out;
}

async function createGitArchive(tempDir, files, { format = 'tar.gz', prefix = 'repo-main/' } = {}) {
  const repoDir = join(tempDir, 'repo');
  await mkdir(repoDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = join(repoDir, rel);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content);
  }
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  execFileSync('git', ['init', '-q'], { cwd: repoDir, env: gitEnv });
  execFileSync('git', ['add', '-A'], { cwd: repoDir, env: gitEnv });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: repoDir, env: gitEnv });
  const args = ['archive', `--format=${format}`];
  if (prefix) args.push(`--prefix=${prefix}`);
  args.push('HEAD');
  const data = execFileSync('git', args, { cwd: repoDir, env: gitEnv, maxBuffer: 20 * 1024 * 1024 });
  const outFile = join(tempDir, format === 'tar.gz' ? 'archive.tar.gz' : 'archive.tar');
  await writeFile(outFile, data);
  return outFile;
}

test('extractTarGz handles real git archive with >100B UTF-8 Chinese paths, deep dirs, binary files, and sensitive filtering', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-git-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const longChinesePath = '深度策划材料/二零二六年商业提案研究底稿/消费者访谈逐字稿与多维度洞察矩阵分析报告正文最终版.md';
  assert.ok(Buffer.byteLength(`repo-deadbeef/${longChinesePath}`, 'utf8') > 120);
  const files = {
    'SKILL.md': Buffer.from('---\nname: test-skill\n---\nHello\n', 'utf8'),
    [longChinesePath]: Buffer.from('# 中文长路径测试\n内容完整保留\n', 'utf8'),
    'a/b/c/d/empty.txt': Buffer.alloc(0),
    'a/b/c/d/exact512.bin': Buffer.alloc(512, 0xab),
    'a/b/c/d/bin513.bin': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, ...new Array(507).fill(0x2a)]),
    '.env': Buffer.from('SECRET=should-not-extract\n'),
    '.env.example': Buffer.from('SECRET=placeholder\n'),
    'sub/.venv/bin/python': Buffer.from('#!/bin/sh\n'),
    'node_modules/leftpad/index.js': Buffer.from('module.exports = 1;\n'),
    'certs/prod.pem': Buffer.from('PRIVATE CERT'),
    'certs/prod.key': Buffer.from('PRIVATE KEY'),
    'docs/key-notes.md': Buffer.from('not a .key file'),
  };
  const archive = await createGitArchive(temp, files, { format: 'tar.gz', prefix: 'repo-deadbeef/' });
  const dest = join(temp, 'out');
  await extractTarGz(archive, dest, { strip: 1 });

  const extracted = await listFilesRecursive(dest);
  const expectedKeys = [
    'SKILL.md',
    longChinesePath,
    'a/b/c/d/empty.txt',
    'a/b/c/d/exact512.bin',
    'a/b/c/d/bin513.bin',
    '.env.example',
    'docs/key-notes.md',
  ].sort();
  assert.deepEqual([...extracted.keys()].sort(), expectedKeys);
  for (const key of expectedKeys) {
    assert.deepEqual(extracted.get(key), files[key], `byte mismatch for ${key}`);
  }
  for (const blocked of ['.env', 'sub/.venv', 'node_modules', 'certs/prod.pem', 'certs/prod.key']) {
    await assert.rejects(lstat(join(dest, blocked)), { code: 'ENOENT' });
  }
});

test('P7b: randomized real git archives with UTF-8 Chinese long paths and sensitive files match byte-for-byte', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-prop-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const segGen = gen.oneOf([
    'docs', 'assets', 'scripts', '策划底稿', '消费者访谈洞察记录',
    '商业提案核心主线与多维度论证分析矩阵目录',
    'sub-dir_01',
  ]);
  const fileNameGen = gen.oneOf([
    'readme.md', 'data.json', '说明文档.md',
    '超长中文文件名用于强制触发PAX扩展头路径解析校验测试报告最终归档版本.md',
    '.env', 'secret.key', 'cert.pem',
  ]);
  const caseGen = gen.record({
    prefix: gen.oneOf(['repo-abc123/', 'thePlannerIvan-skill-0123456789abcdef/']),
    entries: gen.array(gen.record({
      dirs: gen.array(segGen, { min: 0, max: 3 }),
      name: fileNameGen,
      size: gen.oneOf([0, 1, 17, 511, 512, 513, 1500]),
      byteVal: gen.int(0, 255),
    }), { min: 1, max: 6 }),
  });

  let iter = 0;
  await forAllAsync(caseGen, async sample => {
    const runDir = join(temp, `run-${iter++}`);
    const files = { 'SKILL.md': Buffer.from('---\nname: prop\n---\n') };
    for (let i = 0; i < sample.entries.length; i += 1) {
      const e = sample.entries[i];
      const baseName = e.name.startsWith('.') || /\.(pem|key)$/.test(e.name) ? e.name : `${i}-${e.name}`;
      const rel = [...e.dirs, baseName].join('/');
      files[rel] = Buffer.alloc(e.size, e.byteVal);
    }
    const archive = await createGitArchive(runDir, files, { format: 'tar.gz', prefix: sample.prefix });
    const dest = join(runDir, 'out');
    await extractTarGz(archive, dest, { strip: 1 });
    const extracted = await listFilesRecursive(dest);
    const expected = new Map();
    for (const [rel, buf] of Object.entries(files)) {
      if (!isSensitiveArchivePath(rel.split('/'))) expected.set(rel, buf);
    }
    assert.deepEqual([...extracted.keys()].sort(), [...expected.keys()].sort());
    for (const [rel, buf] of expected) {
      assert.deepEqual(extracted.get(rel), buf, `mismatch on ${rel}`);
    }
    await rm(runDir, { recursive: true, force: true });
  }, { runs: 15, maxShrinks: 10 });
});

test('P7b: rejects malicious tar.gz archives (symlinks, hardlinks, special files, traversal, absolute paths, NUL, bombs) before writing any file', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-malicious-'));
  t.after(() => rm(temp, { recursive: true, force: true }));

  const cases = [
    {
      label: 'symlink after benign file',
      entries: [
        { name: 'repo/SKILL.md', data: 'benign' },
        { name: 'repo/escape', typeflag: '2', linkname: '/etc/passwd' },
      ],
    },
    {
      label: 'hardlink',
      entries: [
        { name: 'repo/SKILL.md', data: 'benign' },
        { name: 'repo/hard', typeflag: '1', linkname: 'repo/SKILL.md' },
      ],
    },
    {
      label: 'char device',
      entries: [{ name: 'repo/dev', typeflag: '3' }],
    },
    {
      label: 'block device',
      entries: [{ name: 'repo/blk', typeflag: '4' }],
    },
    {
      label: 'fifo pipe',
      entries: [{ name: 'repo/pipe', typeflag: '6' }],
    },
    {
      label: 'unknown typeflag',
      entries: [{ name: 'repo/weird', typeflag: 'Z' }],
    },
    {
      label: 'dotdot traversal in ustar name',
      entries: [
        { name: 'repo/SKILL.md', data: 'benign' },
        { name: 'repo/../../outside.txt', data: 'evil' },
      ],
    },
    {
      label: 'dotdot traversal hidden in PAX x path',
      entries: [
        { name: 'repo/SKILL.md', data: 'benign' },
        { name: 'PaxHeader', typeflag: 'x', data: makePaxPayload({ path: 'repo/sub/../../outside.txt' }) },
        { name: 'repo/innocent.txt', data: 'evil' },
      ],
    },
    {
      label: 'absolute path in ustar name',
      entries: [{ name: '/tmp/evil.txt', data: 'evil' }],
    },
    {
      label: 'absolute path in PAX x path',
      entries: [
        { name: 'PaxHeader', typeflag: 'x', data: makePaxPayload({ path: '/etc/shadow' }) },
        { name: 'repo/innocent.txt', data: 'evil' },
      ],
    },
    {
      label: 'NUL byte in PAX x path',
      entries: [
        { name: 'PaxHeader', typeflag: 'x', data: makePaxPayload({ path: 'repo/ok.txt\0evil' }) },
        { name: 'repo/innocent.txt', data: 'evil' },
      ],
    },
    {
      label: 'backslash traversal',
      entries: [{ name: 'repo/..\\..\\evil.txt', data: 'evil' }],
    },
    {
      label: 'declared >400 MiB size in ustar header (zip bomb)',
      entries: [{ name: 'repo/bomb.bin', declaredSize: 401 * 1024 * 1024 }],
    },
    {
      label: 'declared >400 MiB size in PAX x size (zip bomb)',
      entries: [
        { name: 'PaxHeader', typeflag: 'x', data: makePaxPayload({ size: String(401 * 1024 * 1024) }) },
        { name: 'repo/bomb.bin', declaredSize: 0 },
      ],
    },
    {
      label: 'declared >400 MiB bomb hidden in filtered .env path',
      entries: [{ name: 'repo/.env', declaredSize: 401 * 1024 * 1024 }],
    },
  ];

  for (let i = 0; i < cases.length; i += 1) {
    const c = cases[i];
    const tgz = join(temp, `bad-${i}.tar.gz`);
    const dest = join(temp, `dest-${i}`);
    await writeFile(tgz, gzipSync(buildTar(c.entries)));
    await assert.rejects(extractTarGz(tgz, dest, { strip: 1 }), /不支持/, `case failed to reject: ${c.label}`);
    // Two-pass validation ensures even preceding benign files are never written.
    await assert.rejects(lstat(join(dest, 'SKILL.md')), { code: 'ENOENT' }, `benign file leaked on failure: ${c.label}`);
  }
});

test('extractTarGz applies PAX x size override, scopes x to next entry only, excludes .git, and enforces noChmod', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-pax-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const payload = Buffer.from('pax-sized-body-12345');
  const tarBuf = buildTar([
    { name: 'pax_global_header', typeflag: 'g', data: makePaxPayload({ comment: 'a'.repeat(40) }) },
    { name: 'PaxHeader', typeflag: 'x', data: makePaxPayload({ path: 'repo/renamed-via-pax.txt', size: String(payload.length) }) },
    { name: 'repo/ignored-name.txt', declaredSize: 0, data: payload, mode: 0o4777 },
    { name: 'repo/next.txt', data: 'second-file' },
    { name: 'repo/.git/config', data: '[core]\n' },
  ]);
  const tgz = join(temp, 'pax.tar.gz');
  const dest = join(temp, 'out');
  await writeFile(tgz, gzipSync(tarBuf));
  await extractTarGz(tgz, dest, { strip: 1 });

  assert.equal(await readFile(join(dest, 'renamed-via-pax.txt'), 'utf8'), 'pax-sized-body-12345');
  assert.equal(await readFile(join(dest, 'next.txt'), 'utf8'), 'second-file');
  await assert.rejects(lstat(join(dest, 'ignored-name.txt')), { code: 'ENOENT' });
  await assert.rejects(lstat(join(dest, '.git')), { code: 'ENOENT' });
  if (process.platform !== 'win32') {
    const mode = (await lstat(join(dest, 'renamed-via-pax.txt'))).mode & 0o7777;
    assert.equal(mode & 0o4000, 0, 'setuid bit must not be applied (noChmod)');
    assert.equal(mode & 0o002, 0, 'world-writable bit must not be applied (noChmod)');
  }
});

test('extractTarGz refuses corrupted header checksums, truncated archives, and pre-existing symlink escape inside dest', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-corrupt-'));
  t.after(() => rm(temp, { recursive: true, force: true }));

  // 1. Corrupted checksum
  const goodTar = buildTar([{ name: 'repo/ok.txt', data: 'hello' }]);
  const badCsum = Buffer.from(goodTar);
  badCsum[148] = '9'.charCodeAt(0);
  const badCsumFile = join(temp, 'bad-csum.tar.gz');
  await writeFile(badCsumFile, gzipSync(badCsum));
  await assert.rejects(extractTarGz(badCsumFile, join(temp, 'out1'), { strip: 1 }));

  // 2. Truncated payload
  const trunc = goodTar.subarray(0, 520);
  const truncFile = join(temp, 'trunc.tar.gz');
  await writeFile(truncFile, gzipSync(trunc));
  await assert.rejects(extractTarGz(truncFile, join(temp, 'out2'), { strip: 1 }));

  // 3. Pre-existing symlink escape inside dest
  const outside = join(temp, 'outside');
  await mkdir(outside, { recursive: true });
  const dest3 = join(temp, 'out3');
  await mkdir(dest3, { recursive: true });
  await symlink(outside, join(dest3, 'sub'));
  const benignFile = join(temp, 'benign.tar.gz');
  await writeFile(benignFile, gzipSync(buildTar([{ name: 'repo/sub/escaped.txt', data: 'nope' }])));
  await assert.rejects(extractTarGz(benignFile, dest3, { strip: 1 }));
  await assert.rejects(lstat(join(outside, 'escaped.txt')), { code: 'ENOENT' });
  // 4. Non-gzip garbage input
  const garbageFile = join(temp, 'not-gzip.tar.gz');
  await writeFile(garbageFile, Buffer.from('<html>502 Bad Gateway</html>'));
  await assert.rejects(extractTarGz(garbageFile, join(temp, 'out4'), { strip: 1 }));

  // 5. Cumulative unpacked size exceeding limit across multiple entries
  const multiTar = buildTar([
    { name: 'repo/a.bin', data: Buffer.alloc(1024, 1) },
    { name: 'repo/b.bin', data: Buffer.alloc(1024, 2) },
    { name: 'repo/c.bin', data: Buffer.alloc(1024, 3) },
  ]);
  const multiFile = join(temp, 'multi.tar.gz');
  await writeFile(multiFile, gzipSync(multiTar));
  await assert.rejects(extractTarGz(multiFile, join(temp, 'out5'), { strip: 1, maxUnpackedBytes: 2048 }), /不支持/);
  await assert.rejects(lstat(join(temp, 'out5', 'a.bin')), { code: 'ENOENT' });
});

test('extractTar supports uncompressed tar archives with strip=0', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pf-archive-raw-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const archive = await createGitArchive(temp, { 'lib/a.js': Buffer.from('export const x = 1;\n') }, { format: 'tar', prefix: '' });
  const dest = join(temp, 'out');
  await extractTar(archive, dest, { strip: 0, filter: null });
  assert.equal(await readFile(join(dest, 'lib/a.js'), 'utf8'), 'export const x = 1;\n');
});
