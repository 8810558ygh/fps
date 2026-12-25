'use strict';

const fs = require('fs');
const path = require('path');
const { ensureDir, readJson, sha256File, writeJsonAtomic } = require('./fs-utils');

const SEGMENT_SIZE = 8 * 1024 * 1024;
const MAX_SEGMENT_WORKERS = 4;
const MAX_RETRIES = 5;
const RETRY_BASE_DELAY_MS = 500;
const RETRY_MAX_DELAY_MS = 8000;
const STALL_TIMEOUT_MS = 30000;
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

class DownloadError extends Error {
  constructor(message, {
    code = 'DOWNLOAD_ERROR',
    status = 0,
    retryable = false,
    retryAfterMs = 0,
  } = {}) {
    super(message);
    this.name = 'DownloadError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

function abortError() {
  const error = new Error('下载已取消');
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfter(headers) {
  const value = headers?.get?.('retry-after');
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0;
}

function createRetryOptions(options) {
  const maxRetries = Number.isInteger(options.maxRetries)
    ? Math.max(0, options.maxRetries)
    : MAX_RETRIES;
  const retryBaseDelayMs = Number.isFinite(Number(options.retryBaseDelayMs))
    ? Math.max(0, Number(options.retryBaseDelayMs))
    : RETRY_BASE_DELAY_MS;
  const retryMaxDelayMs = Number.isFinite(Number(options.retryMaxDelayMs))
    ? Math.max(retryBaseDelayMs, Number(options.retryMaxDelayMs))
    : Math.max(retryBaseDelayMs, RETRY_MAX_DELAY_MS);
  const stallTimeoutMs = Number.isFinite(Number(options.stallTimeoutMs))
    ? Math.max(0, Number(options.stallTimeoutMs))
    : STALL_TIMEOUT_MS;
  const random = typeof options.random === 'function' ? options.random : Math.random;
  return { maxRetries, retryBaseDelayMs, retryMaxDelayMs, stallTimeoutMs, random };
}

function retryableError(message, code) {
  return new DownloadError(message, { code, retryable: true });
}

function httpError(response, action) {
  const status = Number(response.status) || 0;
  const retryable = RETRYABLE_STATUS.has(status);
  return new DownloadError(`${action}：HTTP ${status}`, {
    code: 'HTTP_ERROR',
    status,
    retryable,
    retryAfterMs: retryable ? parseRetryAfter(response.headers) : 0,
  });
}

async function cancelBody(response) {
  try { await response?.body?.cancel(); } catch {}
}

async function runWithRetry(operation, options, signal) {
  let attempt = 0;
  while (true) {
    throwIfAborted(signal);
    try {
      return await operation(attempt);
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (!error?.retryable || attempt >= options.maxRetries) throw error;
      const exponential = options.retryBaseDelayMs * (2 ** attempt);
      const jitter = options.retryBaseDelayMs
        ? Math.floor(options.random() * Math.min(options.retryBaseDelayMs, 250))
        : 0;
      const requested = Math.max(exponential + jitter, Number(error.retryAfterMs) || 0);
      const delay = Math.min(options.retryMaxDelayMs, requested);
      attempt++;
      await wait(delay, signal);
    }
  }
}

function createStallGuard(parentSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timer = null;
  const abortFromParent = () => controller.abort();
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true });

  function reset() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (controller.signal.aborted || !timeoutMs) return;
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    timer.unref?.();
  }

  reset();
  return {
    signal: controller.signal,
    reset,
    get timedOut() {
      return timedOut;
    },
    dispose() {
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener('abort', abortFromParent);
    },
  };
}

function classifyNetworkError(error, guard, parentSignal, message) {
  if (parentSignal?.aborted) return abortError();
  if (error?.name === 'AbortError' && error?.code === 'ABORT_ERR') return error;
  if (guard.timedOut) return retryableError(`${message}：连接超时`, 'TIMEOUT');
  if (error?.retryable || error?.name === 'DownloadError') return error;
  const detail = error?.message ? `：${error.message}` : '';
  return retryableError(`${message}${detail}`, 'NETWORK_ERROR');
}

async function performFetch(fetchImpl, url, init, guard, parentSignal, action) {
  guard.reset();
  try {
    return await fetchImpl(url, {
      redirect: 'follow',
      ...init,
      signal: guard.signal,
    });
  } catch (error) {
    throw classifyNetworkError(error, guard, parentSignal, `${action}失败`);
  }
}

function writeAllSync(fileDescriptor, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = fs.writeSync(
      fileDescriptor,
      buffer,
      offset,
      buffer.length - offset
    );
    if (!written) throw new Error('写入下载文件失败');
    offset += written;
  }
}

async function readBodyToFile(response, filePath, {
  maxBytes,
  expectedBodyBytes = 0,
  onBytes,
  guard,
  parentSignal,
}) {
  if (!response.body) throw retryableError('下载响应没有文件内容', 'EMPTY_RESPONSE');
  const reader = response.body.getReader();
  let received = 0;
  let completed = false;
  const output = fs.openSync(filePath, 'a');
  try {
    while (true) {
      guard.reset();
      let result;
      try {
        result = await reader.read();
      } catch (error) {
        throw classifyNetworkError(error, guard, parentSignal, '读取下载数据失败');
      }
      if (result.done) {
        completed = true;
        break;
      }
      const chunk = Buffer.from(result.value);
      if (Number.isFinite(maxBytes) && received + chunk.length > maxBytes) {
        throw new DownloadError('下载内容超过清单声明的大小', {
          code: 'BODY_TOO_LARGE',
        });
      }
      writeAllSync(output, chunk);
      received += chunk.length;
      onBytes(chunk.length);
      guard.reset();
    }
  } finally {
    fs.closeSync(output);
    if (!completed) {
      try { await reader.cancel(); } catch {}
    }
    try { reader.releaseLock(); } catch {}
  }
  if (expectedBodyBytes && received !== expectedBodyBytes) {
    throw retryableError(
      `响应内容不完整：需要 ${expectedBodyBytes} 字节，实际 ${received} 字节`,
      'TRUNCATED_RESPONSE'
    );
  }
  return received;
}

function createProgressReporter(onProgress) {
  let lastAt = 0;
  return (received, total) => {
    const now = Date.now();
    if (received < total && now - lastAt < 80) return;
    lastAt = now;
    onProgress?.({
      received: Math.max(0, received),
      total: Math.max(0, total),
      percent: total > 0 ? Math.min(100, received / total * 100) : 0,
    });
  };
}

function normalizedHash(value) {
  return String(value || '').trim().toUpperCase();
}

async function fileMatches(filePath, expectedSize, expectedHash) {
  if (!fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (expectedSize && stat.size !== expectedSize) return null;
  const hash = await sha256File(filePath);
  if (expectedHash && hash !== expectedHash) return null;
  return { path: filePath, size: stat.size, sha256: hash };
}

async function finalizeTemporaryFile(temporaryPath, destination, options, report) {
  const actualSize = fs.statSync(temporaryPath).size;
  const expectedSize = Math.max(0, Number(options.expectedSize) || 0);
  if (expectedSize && actualSize !== expectedSize) {
    throw new DownloadError(
      `文件大小不匹配：需要 ${expectedSize} 字节，实际 ${actualSize} 字节`,
      { code: 'SIZE_MISMATCH' }
    );
  }
  const digest = await sha256File(temporaryPath);
  const expectedHash = normalizedHash(options.sha256);
  if (expectedHash && digest !== expectedHash) {
    throw new DownloadError('文件 SHA-256 校验失败', {
      code: 'CHECKSUM_MISMATCH',
    });
  }
  try { fs.rmSync(destination, { force: true }); } catch {}
  fs.renameSync(temporaryPath, destination);
  report(actualSize, actualSize);
  return { path: destination, size: actualSize, sha256: digest };
}

function removePath(targetPath) {
  try { fs.rmSync(targetPath, { recursive: true, force: true }); } catch {}
}

function cleanupTransferFiles(destination) {
  removePath(`${destination}.part`);
  removePath(`${destination}.part.json`);
  removePath(`${destination}.segments`);
}

function directCheckpointMatches(metadata, url, expectedSize, expectedHash) {
  return metadata?.schemaVersion === 1
    && metadata.url === url
    && Number(metadata.expectedSize) === expectedSize
    && normalizedHash(metadata.sha256) === expectedHash;
}

function prepareDirectCheckpoint(destination, url, expectedSize, expectedHash) {
  const partPath = `${destination}.part`;
  const metadataPath = `${destination}.part.json`;
  if (!expectedSize) {
    removePath(partPath);
    removePath(metadataPath);
    return 0;
  }
  const metadata = readJson(metadataPath, null);
  const partSize = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
  if (directCheckpointMatches(metadata, url, expectedSize, expectedHash)
      && partSize <= expectedSize) {
    return partSize;
  }
  removePath(partPath);
  removePath(metadataPath);
  writeJsonAtomic(metadataPath, {
    schemaVersion: 1,
    url,
    expectedSize,
    sha256: expectedHash,
  });
  return 0;
}

function parseContentRange(value) {
  const match = String(value || '').trim().match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === '*' ? 0 : Number(match[3]),
  };
}

function validateContentRange(response, requestedStart, requestedEnd, expectedSize) {
  const range = parseContentRange(response.headers.get('content-range'));
  if (!range
      || range.start !== requestedStart
      || range.end < range.start
      || range.end > requestedEnd
      || (expectedSize && range.total && range.total !== expectedSize)) {
    throw retryableError('服务器返回了无效的分段范围', 'INVALID_CONTENT_RANGE');
  }
  const span = range.end - range.start + 1;
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > 0 && contentLength !== span) {
    throw retryableError('分段响应长度与 Content-Range 不一致', 'INVALID_SEGMENT_LENGTH');
  }
  return { ...range, span };
}

async function downloadLocalFile(url, destination, options, report) {
  const temporaryPath = `${destination}.part`;
  const sourcePath = new URL(url);
  const expectedSize = Math.max(0, Number(options.expectedSize) || 0) || fs.statSync(sourcePath).size;
  let received = 0;
  const input = fs.createReadStream(sourcePath);
  const output = fs.openSync(temporaryPath, 'w');
  try {
    for await (const chunk of input) {
      throwIfAborted(options.signal);
      writeAllSync(output, chunk);
      received += chunk.length;
      report(received, expectedSize);
    }
  } finally {
    fs.closeSync(output);
    input.destroy();
  }
  return finalizeTemporaryFile(temporaryPath, destination, options, report);
}

async function downloadDirectHttp(url, destination, options, report, retryOptions) {
  const fetchImpl = options.fetchImpl || global.fetch;
  const temporaryPath = `${destination}.part`;
  const expectedSize = Math.max(0, Number(options.expectedSize) || 0);
  const expectedHash = normalizedHash(options.sha256);
  let received = prepareDirectCheckpoint(
    destination,
    url,
    expectedSize,
    expectedHash
  );
  report(received, expectedSize);

  while (!expectedSize || received < expectedSize) {
    const gotBytes = await runWithRetry(async () => {
      const diskSize = fs.existsSync(temporaryPath) ? fs.statSync(temporaryPath).size : 0;
      if (diskSize > expectedSize && expectedSize) {
        fs.truncateSync(temporaryPath, 0);
        received = 0;
      } else {
        received = diskSize;
      }
      const offset = received;
      const rangeEnd = expectedSize ? expectedSize - 1 : '';
      const headers = { 'cache-control': 'no-cache' };
      if (offset > 0) headers.Range = `bytes=${offset}-${rangeEnd}`;
      const guard = createStallGuard(options.signal, retryOptions.stallTimeoutMs);
      let response = null;
      try {
        response = await performFetch(
          fetchImpl,
          url,
          { headers },
          guard,
          options.signal,
          '下载文件'
        );
        if (response.status === 416 && offset > 0) {
          await cancelBody(response);
          fs.truncateSync(temporaryPath, 0);
          received = 0;
          throw retryableError('服务器拒绝了恢复位置，正在重新下载', 'RANGE_REJECTED');
        }
        if (!response.ok) {
          const error = httpError(response, '下载文件');
          await cancelBody(response);
          throw error;
        }
        let maxBytes = expectedSize ? expectedSize - received : Infinity;
        let expectedBodyBytes = Number(response.headers.get('content-length') || 0);
        if (response.status === 206) {
          if (!expectedSize) {
            await cancelBody(response);
            throw new DownloadError('未知总大小不支持恢复下载', {
              code: 'INVALID_CONTENT_RANGE',
            });
          }
          const range = validateContentRange(
            response,
            offset,
            Math.max(offset, expectedSize - 1),
            expectedSize
          );
          maxBytes = range.span;
          expectedBodyBytes = range.span;
        } else if (response.status === 200 && offset > 0) {
          fs.truncateSync(temporaryPath, 0);
          received = 0;
          report(0, expectedSize);
          maxBytes = expectedSize || Infinity;
        }
        if (expectedSize && expectedBodyBytes > maxBytes) {
          await cancelBody(response);
          throw new DownloadError('服务器返回的文件大小超过清单声明', {
            code: 'BODY_TOO_LARGE',
          });
        }
        const offsetBeforeRead = received;
        const wrote = await readBodyToFile(response, temporaryPath, {
          maxBytes,
          expectedBodyBytes,
          guard,
          parentSignal: options.signal,
          onBytes(bytes) {
            received += bytes;
            report(received, expectedSize || received);
          },
        });
        if (wrote !== expectedBodyBytes && expectedBodyBytes) {
          throw retryableError('下载响应提前结束', 'TRUNCATED_RESPONSE');
        }
        if (expectedSize && received < expectedSize && received === offsetBeforeRead) {
          throw retryableError('服务器没有返回新的下载数据', 'EMPTY_RESPONSE');
        }
        return wrote;
      } finally {
        guard.dispose();
      }
    }, retryOptions, options.signal);
    if (!expectedSize || (gotBytes === 0 && received >= expectedSize)) break;
  }

  return finalizeTemporaryFile(temporaryPath, destination, options, report);
}

async function supportsRanges(url, expectedSize, options, retryOptions) {
  const fetchImpl = options.fetchImpl || global.fetch;
  try {
    const response = await runWithRetry(async () => {
      const guard = createStallGuard(options.signal, retryOptions.stallTimeoutMs);
      try {
        const value = await performFetch(
          fetchImpl,
          url,
          {
            method: 'HEAD',
            headers: { 'cache-control': 'no-cache' },
          },
          guard,
          options.signal,
          '检查分段下载'
        );
        if (!value.ok) {
          const error = httpError(value, '检查分段下载');
          await cancelBody(value);
          throw error;
        }
        return {
          acceptsRanges: /\bbytes\b/i.test(value.headers.get('accept-ranges') || ''),
          remoteSize: Number(value.headers.get('content-length') || 0),
        };
      } finally {
        guard.dispose();
      }
    }, retryOptions, options.signal);
    return response.acceptsRanges
      && (!response.remoteSize || response.remoteSize === expectedSize);
  } catch (error) {
    if (error?.name === 'AbortError' || options.signal?.aborted) throw abortError();
    return false;
  }
}

function segmentCheckpointMatches(metadata, url, expectedSize, expectedHash, segmentSize) {
  return metadata?.schemaVersion === 1
    && metadata.url === url
    && Number(metadata.expectedSize) === expectedSize
    && normalizedHash(metadata.sha256) === expectedHash
    && Number(metadata.segmentSize) === segmentSize;
}

function prepareSegmentDirectory(destination, url, expectedSize, expectedHash, segmentSize) {
  const segmentDirectory = `${destination}.segments`;
  const metadataPath = path.join(segmentDirectory, 'checkpoint.json');
  const partsDirectory = path.join(segmentDirectory, 'segments');
  const metadata = readJson(metadataPath, null);
  if (!segmentCheckpointMatches(metadata, url, expectedSize, expectedHash, segmentSize)) {
    removePath(segmentDirectory);
  }
  ensureDir(partsDirectory);
  writeJsonAtomic(metadataPath, {
    schemaVersion: 1,
    url,
    expectedSize,
    sha256: expectedHash,
    segmentSize,
  });

  const segments = [];
  for (let start = 0, index = 0; start < expectedSize; start += segmentSize, index++) {
    const end = Math.min(expectedSize - 1, start + segmentSize - 1);
    const partPath = path.join(partsDirectory, `${String(index).padStart(4, '0')}.part`);
    let received = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    if (received > end - start + 1) {
      removePath(partPath);
      received = 0;
    }
    segments.push({ index, start, end, path: partPath, received });
  }
  return { segmentDirectory, partsDirectory, segments };
}

function appendSegmentFile(sourcePath, output) {
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const input = fs.openSync(sourcePath, 'r');
  try {
    while (true) {
      const read = fs.readSync(input, buffer, 0, buffer.length, null);
      if (!read) break;
      writeAllSync(output, buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(input);
  }
}

async function downloadSegmented(url, destination, options, report, retryOptions) {
  const expectedSize = Math.max(0, Number(options.expectedSize) || 0);
  const segmentSize = Number(options.segmentSize) || SEGMENT_SIZE;
  const maxWorkers = Math.max(
    1,
    Math.min(MAX_SEGMENT_WORKERS, Number(options.maxSegmentWorkers) || MAX_SEGMENT_WORKERS)
  );
  const expectedHash = normalizedHash(options.sha256);
  if (!expectedSize || expectedSize < segmentSize * 2) return null;

  const checkpoint = prepareSegmentDirectory(
    destination,
    url,
    expectedSize,
    expectedHash,
    segmentSize
  );
  const segments = checkpoint.segments;
  const hadPartialData = segments.some(segment => segment.received > 0);
  if (!hadPartialData
      && !await supportsRanges(url, expectedSize, options, retryOptions)) {
    removePath(checkpoint.segmentDirectory);
    return null;
  }

  let completedBytes = segments.reduce((total, segment) => total + segment.received, 0);
  report(completedBytes, expectedSize);
  const shared = {
    stop: false,
    rangeUnsupported: false,
    failure: null,
    controller: new AbortController(),
  };
  const abortFromParent = () => shared.controller.abort();
  if (options.signal?.aborted) abortFromParent();
  else options.signal?.addEventListener('abort', abortFromParent, { once: true });
  let nextSegment = 0;
  const fetchImpl = options.fetchImpl || global.fetch;

  async function transferSegment(segment) {
    const segmentSizeInBytes = segment.end - segment.start + 1;
    while (segment.received < segmentSizeInBytes && !shared.stop) {
      throwIfAborted(shared.controller.signal);
      await runWithRetry(async () => {
        const start = segment.start + segment.received;
        const headers = {
          Range: `bytes=${start}-${segment.end}`,
          'cache-control': 'no-cache',
        };
        const guard = createStallGuard(
          shared.controller.signal,
          retryOptions.stallTimeoutMs
        );
        try {
          const response = await performFetch(
            fetchImpl,
            url,
            { headers },
            guard,
            shared.controller.signal,
            '分段下载'
          );
          if (response.status === 200) {
            await cancelBody(response);
            shared.rangeUnsupported = true;
            shared.stop = true;
            shared.controller.abort();
            throw new DownloadError('服务器不支持分段下载', {
              code: 'RANGE_UNSUPPORTED',
            });
          }
          if (!response.ok) {
            const error = httpError(response, '分段下载');
            await cancelBody(response);
            throw error;
          }
          if (response.status !== 206) {
            await cancelBody(response);
            throw new DownloadError(`分段下载返回了意外的 HTTP ${response.status}`, {
              code: 'INVALID_RANGE_STATUS',
            });
          }
          const range = validateContentRange(
            response,
            start,
            segment.end,
            expectedSize
          );
          const wrote = await readBodyToFile(response, segment.path, {
            maxBytes: range.span,
            expectedBodyBytes: range.span,
            guard,
            parentSignal: shared.controller.signal,
            onBytes(bytes) {
              segment.received += bytes;
              completedBytes += bytes;
              report(completedBytes, expectedSize);
            },
          });
          if (!wrote) {
            throw retryableError('分段响应没有数据', 'EMPTY_RESPONSE');
          }
        } finally {
          guard.dispose();
        }
      }, retryOptions, shared.controller.signal);
    }
  }

  async function worker() {
    try {
      while (!shared.stop) {
        throwIfAborted(shared.controller.signal);
        const segment = segments[nextSegment++];
        if (!segment) return;
        if (segment.received < segment.end - segment.start + 1) {
          await transferSegment(segment);
        }
      }
    } catch (error) {
      if (options.signal?.aborted) return;
      if (shared.rangeUnsupported) return;
      if (!shared.failure && error?.name !== 'AbortError') shared.failure = error;
      shared.stop = true;
      shared.controller.abort();
    }
  }

  try {
    await Promise.all(Array.from(
      { length: Math.min(maxWorkers, segments.length) },
      () => worker()
    ));
  } finally {
    options.signal?.removeEventListener('abort', abortFromParent);
  }

  if (options.signal?.aborted) throw abortError();
  if (shared.rangeUnsupported) {
    removePath(checkpoint.segmentDirectory);
    return null;
  }
  if (shared.failure) throw shared.failure;
  if (segments.some(segment => segment.received !== segment.end - segment.start + 1)) {
    throw new Error('分段下载尚未完成');
  }

  const temporaryPath = `${destination}.part`;
  const output = fs.openSync(temporaryPath, 'w');
  try {
    for (const segment of segments) appendSegmentFile(segment.path, output);
  } finally {
    fs.closeSync(output);
  }
  const result = await finalizeTemporaryFile(temporaryPath, destination, options, report);
  removePath(checkpoint.segmentDirectory);
  return result;
}

async function downloadFile(url, destination, options = {}) {
  ensureDir(path.dirname(destination));
  const report = createProgressReporter(options.onProgress);
  const expectedSize = Math.max(0, Number(options.expectedSize) || 0);
  const expectedHash = normalizedHash(options.sha256);
  const validExisting = await fileMatches(destination, expectedSize, expectedHash);
  if (validExisting) {
    cleanupTransferFiles(destination);
    report(validExisting.size, validExisting.size);
    return validExisting;
  }

  const retryOptions = createRetryOptions(options);
  let cleanRetryUsed = false;
  while (true) {
    try {
      if (url.startsWith('file:')) {
        return await downloadLocalFile(url, destination, options, report);
      }
      if (options.segmented !== false
          && /^https?:/i.test(url)
          && expectedSize >= (Number(options.segmentSize) || SEGMENT_SIZE) * 2) {
        const segmented = await downloadSegmented(
          url,
          destination,
          options,
          report,
          retryOptions
        );
        if (segmented) {
          cleanupTransferFiles(destination);
          return segmented;
        }
      }
      const direct = await downloadDirectHttp(
        url,
        destination,
        options,
        report,
        retryOptions
      );
      cleanupTransferFiles(destination);
      return direct;
    } catch (error) {
      if (options.signal?.aborted || error?.name === 'AbortError') throw abortError();
      if (error?.code === 'CHECKSUM_MISMATCH' || error?.code === 'SIZE_MISMATCH') {
        cleanupTransferFiles(destination);
        if (!cleanRetryUsed) {
          cleanRetryUsed = true;
          report(0, expectedSize);
          continue;
        }
      }
      throw error;
    }
  }
}

module.exports = {
  abortError,
  downloadFile,
};
