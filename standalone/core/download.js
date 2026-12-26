'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('node:stream/promises');

function sha256Bytes(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    let count;
    while ((count = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) hash.update(chunk.subarray(0, count));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function cached(file, expected) {
  try { return sha256File(file) === expected; } catch { return false; }
}

function fail(code, message = code) {
  return Object.assign(new Error(message), { code });
}

async function fetchBytes(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': 'DLSS-Neural-Rendering-Manager/0.1' },
      signal: AbortSignal.timeout(120000)
    });
  } catch (cause) {
    throw fail('downloadNetwork', cause.message || 'Download failed');
  }
  if (!response.ok) throw fail('downloadNetwork', `Download failed (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

async function fetchVerified(url, expectedSha256, file) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.part';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30 * 60 * 1000) });
    if (!response.ok || !response.body) throw fail('downloadNetwork', 'Download failed (' + response.status + ')');
    await pipeline(response.body, fs.createWriteStream(temp, { flags: 'wx' }));
    if (!cached(temp, expectedSha256)) throw fail('downloadChecksum', 'Downloaded backend checksum mismatch');
    await fs.promises.rename(temp, file);
  } finally {
    await fs.promises.rm(temp, { force: true });
  }
  return file;
}

module.exports = { sha256Bytes, sha256File, cached, fetchBytes, fetchVerified };