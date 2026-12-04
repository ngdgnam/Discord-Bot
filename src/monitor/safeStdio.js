'use strict';

/**
 * Bảo vệ stdout/stderr khỏi lỗi broken pipe (EPIPE / ERR_STREAM_DESTROYED),
 * thường gặp khi chạy trên Plesk/Passenger lúc log pipe bị đóng hoặc xoay vòng log.
 * Một lỗi ghi log không bao giờ được làm sập tiến trình bot hay supervisor.
 */

const IGNORABLE_CODES = new Set([
  'EPIPE',
  'EIO',
  'ERR_STREAM_DESTROYED',
  'ERR_STREAM_WRITE_AFTER_END',
  'ERR_STREAM_PREMATURE_CLOSE'
]);

const isIgnorable = (err) => Boolean(err && IGNORABLE_CODES.has(err.code));

let installed = false;

function guardStream(stream) {
  if (!stream || typeof stream.write !== 'function') return;
  if (stream.__gzwSafeGuarded) return;
  stream.__gzwSafeGuarded = true;

  let broken = false;
  const origWrite = stream.write.bind(stream);

  stream.on('error', (err) => {
    if (isIgnorable(err)) {
      broken = true;
      return;
    }
    // Tránh re-throw gây vòng lặp vô hạn nếu chính stderr lỗi; chỉ đánh dấu nếu cần.
    broken = true;
  });

  stream.write = function safeWrite(chunk, encoding, callback) {
    const cb = typeof encoding === 'function' ? encoding : callback;
    if (broken || stream.destroyed || stream.writableEnded) {
      if (typeof cb === 'function') queueMicrotask(cb);
      return true;
    }
    try {
      return origWrite(chunk, encoding, callback);
    } catch (err) {
      if (isIgnorable(err)) {
        broken = true;
        if (typeof cb === 'function') queueMicrotask(cb);
        return true;
      }
      throw err;
    }
  };
}

function installSafeStdio() {
  if (installed) return;
  installed = true;
  guardStream(process.stdout);
  guardStream(process.stderr);
}

module.exports = { installSafeStdio, guardStream, isIgnorable };
