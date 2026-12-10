// Zero-dependency strict POSIX ustar + PAX (x/g) tar/tar.gz extractor.
// Designed for GitHub codeload (`git archive`) and npm pack archives:
// validates every header, checksum, entry type, path, and size limit in a
// streaming first pass before writing any byte to disk.

import { createReadStream, constants as fsConstants } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { createGunzip } from 'node:zlib';

export const DEFAULT_MAX_UNPACKED_BYTES = 400 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 20_000;
const MAX_PAX_HEADER_BYTES = 1024 * 1024;
const BLOCK_SIZE = 512;
const SENSITIVE_SEGMENT = /^(?:\.(?:git|env|venv)|node_modules)$/iu;
const SENSITIVE_EXT = /\.(?:pem|key)$/iu;

/** Return true when any path segment is sensitive and must not be extracted. */
export function isSensitiveArchivePath(segments) {
  return segments.some(seg => SENSITIVE_SEGMENT.test(seg) || SENSITIVE_EXT.test(seg));
}

function readCString(buf, start, end) {
  let stop = start;
  while (stop < end && buf[stop] !== 0) stop += 1;
  return buf.subarray(start, stop).toString('utf8');
}

function parseOctal(buf, start, end, label) {
  const raw = readCString(buf, start, end).trim();
  if (raw === '') return 0n;
  if (!/^[0-7]+$/.test(raw)) throw new Error(`安装包归档字段无效（${label}）`);
  return BigInt(`0o${raw}`);
}

function parseTarSize(block) {
  if ((block[124] & 0x80) !== 0) {
    if ((block[124] & 0x40) !== 0) throw new Error('安装包包含不支持的负文件长度');
    let value = BigInt(block[124] & 0x7f);
    for (let i = 125; i < 136; i += 1) value = (value << 8n) | BigInt(block[i]);
    return value;
  }
  return parseOctal(block, 124, 136, 'size');
}

function verifyChecksum(block) {
  const expected = parseOctal(block, 148, 156, 'chksum');
  let sum = 0;
  for (let i = 0; i < BLOCK_SIZE; i += 1) {
    sum += i >= 148 && i < 156 ? 0x20 : block[i];
  }
  if (BigInt(sum) !== expected) throw new Error('安装包归档校验和无效');
}

function parsePaxRecords(buf) {
  const records = Object.create(null);
  let offset = 0;
  while (offset < buf.length) {
    const space = buf.indexOf(0x20, offset);
    if (space === -1) throw new Error('安装包 PAX 扩展头格式无效');
    const lenText = buf.subarray(offset, space).toString('ascii');
    if (!/^\d+$/.test(lenText)) throw new Error('安装包 PAX 扩展头长度无效');
    const recordLen = Number(lenText);
    if (!Number.isSafeInteger(recordLen) || recordLen < 5 || offset + recordLen > buf.length) {
      throw new Error('安装包 PAX 扩展头长度越界');
    }
    const end = offset + recordLen;
    if (buf[end - 1] !== 0x0a) throw new Error('安装包 PAX 扩展头缺少换行');
    const body = buf.subarray(space + 1, end - 1);
    const eq = body.indexOf(0x3d);
    if (eq === -1) throw new Error('安装包 PAX 扩展头缺少键值分隔符');
    const key = body.subarray(0, eq).toString('utf8');
    const value = body.subarray(eq + 1).toString('utf8');
    records[key] = value;
    offset = end;
  }
  return records;
}

function validateAndNormalizePath(rawPath, strip) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    throw new Error('安装包包含不支持的文件或路径（空路径）');
  }
  if (rawPath.includes('\0')) throw new Error('安装包包含不支持的文件或路径（含空字节）');
  if (rawPath.includes('\\')) throw new Error('安装包包含不支持的文件或路径（含反斜杠）');
  if (rawPath.startsWith('/')) throw new Error('安装包包含不支持的文件或路径（绝对路径）');
  const rawSegments = rawPath.split('/');
  for (const seg of rawSegments) {
    if (seg === '..') throw new Error('安装包包含不支持的文件或路径（路径穿越）');
    if (/^[A-Za-z]:/.test(seg)) throw new Error('安装包包含不支持的文件或路径（含驱动器前缀）');
  }
  const clean = rawSegments.filter(seg => seg !== '' && seg !== '.');
  return clean.slice(strip);
}

function openTarStream(archivePath, gzip) {
  const fileStream = createReadStream(archivePath);
  if (!gzip) {
    return {
      readable: fileStream,
      close() {
        fileStream.destroy();
      },
    };
  }
  const gunzip = createGunzip();
  fileStream.on('error', err => gunzip.destroy(err));
  fileStream.pipe(gunzip);
  return {
    readable: gunzip,
    close() {
      fileStream.unpipe(gunzip);
      fileStream.destroy();
      gunzip.destroy();
    },
  };
}

class StreamCursor {
  constructor(readable, maxStreamBytes) {
    this.iterator = readable[Symbol.asyncIterator]();
    this.maxStreamBytes = maxStreamBytes;
    this.totalBytes = 0;
    this.chunks = [];
    this.headOffset = 0;
    this.buffered = 0;
    this.eof = false;
  }

  async pull() {
    if (this.eof) return false;
    const { value, done } = await this.iterator.next();
    if (done) {
      this.eof = true;
      return false;
    }
    const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
    if (buf.length === 0) return this.pull();
    this.totalBytes += buf.length;
    if (this.totalBytes > this.maxStreamBytes) {
      throw new Error('安装包包含不支持的超大解压流');
    }
    this.chunks.push(buf);
    this.buffered += buf.length;
    return true;
  }

  takeUpTo(n) {
    const first = this.chunks[0];
    const available = first.length - this.headOffset;
    const take = Math.min(n, available);
    const slice = first.subarray(this.headOffset, this.headOffset + take);
    this.headOffset += take;
    this.buffered -= take;
    if (this.headOffset === first.length) {
      this.chunks.shift();
      this.headOffset = 0;
    }
    return slice;
  }

  async readBlock() {
    while (this.buffered < BLOCK_SIZE) {
      const got = await this.pull();
      if (!got) {
        if (this.buffered === 0) return null;
        throw new Error('安装包归档尾部被截断');
      }
    }
    return this.readBytes(BLOCK_SIZE);
  }

  async readBytes(n) {
    if (n === 0) return Buffer.alloc(0);
    while (this.buffered < n) {
      const got = await this.pull();
      if (!got) throw new Error('安装包归档数据不完整');
    }
    if (this.chunks[0].length - this.headOffset >= n) {
      return Buffer.from(this.takeUpTo(n));
    }
    const out = Buffer.allocUnsafe(n);
    let pos = 0;
    while (pos < n) {
      const piece = this.takeUpTo(n - pos);
      piece.copy(out, pos);
      pos += piece.length;
    }
    return out;
  }

  async discardBytes(n) {
    let remaining = n;
    while (remaining > 0) {
      if (this.buffered === 0) {
        const got = await this.pull();
        if (!got) throw new Error('安装包归档数据不完整');
      }
      const piece = this.takeUpTo(remaining);
      remaining -= piece.length;
    }
  }

  async writeBytesTo(n, handle) {
    let remaining = n;
    while (remaining > 0) {
      if (this.buffered === 0) {
        const got = await this.pull();
        if (!got) throw new Error('安装包归档数据不完整');
      }
      const piece = this.takeUpTo(remaining);
      let written = 0;
      while (written < piece.length) {
        const res = await handle.write(piece, written, piece.length - written);
        written += res.bytesWritten;
      }
      remaining -= piece.length;
    }
  }
}

async function ensureSafeDir(destRoot, segments) {
  let current = destRoot;
  for (const seg of segments) {
    current = join(current, seg);
    if (!current.startsWith(destRoot + sep)) {
      throw new Error('安装包包含不支持的文件或路径（超出目标目录）');
    }
    try {
      const stat = await lstat(current);
      if (stat.isSymbolicLink()) throw new Error('安装包包含不支持的路径（目标存在符号链接）');
      if (!stat.isDirectory()) throw new Error('安装包路径冲突（目录位置存在非目录文件）');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(current);
    }
  }
  return current;
}

async function ensureSafeWriteFile(destRoot, segments, cursor, size) {
  await ensureSafeDir(destRoot, segments.slice(0, -1));
  const target = resolve(destRoot, ...segments);
  if (!target.startsWith(destRoot + sep)) {
    throw new Error('安装包包含不支持的文件或路径（超出目标目录）');
  }
  try {
    const stat = await lstat(target);
    if (stat.isSymbolicLink()) throw new Error('安装包包含不支持的路径（目标存在符号链接）');
    if (stat.isDirectory()) throw new Error('安装包路径冲突（文件位置存在目录）');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | (fsConstants.O_NOFOLLOW ?? 0);
  const handle = await open(target, flags);
  try {
    await cursor.writeBytesTo(size, handle);
  } finally {
    await handle.close();
  }
}

async function walkArchive(archivePath, { gzip, strip, maxUnpackedBytes, maxEntries, onEntry }) {
  const maxStreamBytes = maxUnpackedBytes + 64 * 1024 * 1024;
  const { readable, close } = openTarStream(archivePath, gzip);
  const cursor = new StreamCursor(readable, maxStreamBytes);
  const globalPax = Object.create(null);
  let nextPax = null;
  let zeroBlocks = 0;
  let unpackedBytes = 0;
  let entriesCount = 0;

  try {
    while (true) {
      const block = await cursor.readBlock();
      if (block === null) break;
      if (block.every(byte => byte === 0)) {
        zeroBlocks += 1;
        if (zeroBlocks >= 2) break;
        continue;
      }
      zeroBlocks = 0;
      verifyChecksum(block);

      const rawType = block[156];
      const typeflag = rawType === 0 ? '0' : String.fromCharCode(rawType);
      const headerSizeBig = parseTarSize(block);

      if (typeflag === 'x' || typeflag === 'g') {
        if (headerSizeBig > BigInt(MAX_PAX_HEADER_BYTES)) {
          throw new Error('安装包包含不支持的超大 PAX 扩展头');
        }
        const paxSize = Number(headerSizeBig);
        const paxBuf = await cursor.readBytes(paxSize);
        const pad = (BLOCK_SIZE - (paxSize % BLOCK_SIZE)) % BLOCK_SIZE;
        if (pad > 0) await cursor.discardBytes(pad);
        const parsed = parsePaxRecords(paxBuf);
        if (typeflag === 'g') {
          for (const [k, v] of Object.entries(parsed)) {
            if (v === '') delete globalPax[k];
            else globalPax[k] = v;
          }
        } else {
          nextPax = nextPax ? { ...nextPax, ...parsed } : parsed;
        }
        continue;
      }

      if (typeflag !== '0' && typeflag !== '5') {
        throw new Error(`安装包包含不支持的文件或路径（不支持的条目类型 ${typeflag}）`);
      }

      const pax = nextPax ? { ...globalPax, ...nextPax } : globalPax;
      if (nextPax) {
        for (const [k, v] of Object.entries(nextPax)) {
          if (v === '') delete pax[k];
        }
      }
      nextPax = null;

      let effectiveSizeBig = headerSizeBig;
      if (pax.size !== undefined) {
        if (!/^\d+$/.test(pax.size)) throw new Error('安装包包含不支持的 PAX 文件大小');
        effectiveSizeBig = BigInt(pax.size);
      }
      if (effectiveSizeBig > BigInt(maxUnpackedBytes)) {
        throw new Error('安装包包含不支持的超大文件（超出 400 MB 限制）');
      }
      const size = Number(effectiveSizeBig);

      const ustarName = readCString(block, 0, 100);
      const ustarPrefix = readCString(block, 345, 500);
      const ustarPath = ustarPrefix ? `${ustarPrefix}/${ustarName}` : ustarName;
      const rawPath = pax.path !== undefined ? pax.path : ustarPath;
      const effectiveType = rawType === 0 && rawPath.endsWith('/') ? '5' : typeflag;

      if (effectiveType === '5' && size !== 0) {
        throw new Error('安装包包含不支持的目录载荷');
      }

      const segments = validateAndNormalizePath(rawPath, strip);

      entriesCount += 1;
      if (entriesCount > maxEntries) {
        throw new Error('安装包包含不支持的过多文件条目');
      }
      unpackedBytes += size;
      if (unpackedBytes > maxUnpackedBytes) {
        throw new Error('安装包包含不支持的超大体积（超出 400 MB 限制）');
      }

      const consumed = await onEntry({ type: effectiveType, segments, size, cursor });
      if (!consumed && size > 0) await cursor.discardBytes(size);
      const pad = (BLOCK_SIZE - (size % BLOCK_SIZE)) % BLOCK_SIZE;
      if (pad > 0) await cursor.discardBytes(pad);
    }
  } finally {
    close();
  }
}

async function extractArchive(archivePath, dest, {
  gzip = true,
  strip = 1,
  maxUnpackedBytes = DEFAULT_MAX_UNPACKED_BYTES,
  maxEntries = DEFAULT_MAX_ENTRIES,
  filter = segments => !isSensitiveArchivePath(segments),
} = {}) {
  // Pass 1: strictly validate every entry in the archive before writing to disk.
  await walkArchive(archivePath, {
    gzip,
    strip,
    maxUnpackedBytes,
    maxEntries,
    onEntry: async () => false,
  });

  // Pass 2: extract validated regular files and directories into dest.
  await mkdir(dest, { recursive: true });
  const destRoot = await realpath(dest);
  await walkArchive(archivePath, {
    gzip,
    strip,
    maxUnpackedBytes,
    maxEntries,
    onEntry: async ({ type, segments, size, cursor }) => {
      if (segments.length === 0) return false;
      if (filter && !filter(segments)) return false;
      if (type === '5') {
        await ensureSafeDir(destRoot, segments);
        return false;
      }
      await ensureSafeWriteFile(destRoot, segments, cursor, size);
      return true;
    },
  });
}

/** Validate and extract a gzip-compressed POSIX ustar/PAX archive. */
export async function extractTarGz(archivePath, dest, options = {}) {
  return extractArchive(archivePath, dest, { ...options, gzip: true });
}

/** Validate and extract an uncompressed POSIX ustar/PAX archive. */
export async function extractTar(archivePath, dest, options = {}) {
  return extractArchive(archivePath, dest, { ...options, gzip: false });
}
