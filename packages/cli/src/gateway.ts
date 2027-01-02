import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { safeMedia } from './media.ts';

// One transient origin per export. No static directory, wildcard filesystem route,
// authentication cookie, proxy, CORS grant, or connection to the recorded site.
export async function gateway(
  work: string, files: Map<string, string>, script: string, video?: string, output?: 'multicam',
) {
  if (output && video) throw Error('A composition does not accept a movie input');
  const token = '/' + randomBytes(24).toString('hex') + '/';
  const movie = video || path.join(work, 'partial');
  let descriptor = video || output ? null : fs.openSync(movie, 'wx', 0o600);
  const seal = () => {
    if (descriptor !== null) {
      fs.fsyncSync(descriptor);
      fs.closeSync(descriptor);
      descriptor = null;
    }
  };
  const reset = () => {
    if (descriptor === null) throw Error('Sealed output');
    fs.ftruncateSync(descriptor, 0);
  };
  let host = '';
  const server = http.createServer(async (req, res) => {
    const fail = (code = 404) => {
      if (!res.headersSent) res.writeHead(code);
      res.end();
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (
      !host ||
      req.headers.host !== host ||
      !req.url?.startsWith(token) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return fail(403);
    const key = req.url.slice(token.length);
    try {
      if (req.method === 'POST') {
        if (req.headers.origin !== 'http://' + host) return fail(403);
        const match = !output && /^write\/(\d{1,12})$/.exec(key);
        const size = Number(req.headers['content-length']);
        if (!Number.isSafeInteger(size) || size < 1 || size > 128 * 1024 * 1024) return fail(413);
        const allowed = output === 'multicam'
          ? /^\d{6,9}\.jpg$/.test(key)
          : /^(poster\.png|\d{6,9}\.png|gif|webp)$/.test(key);
        if (!match && !allowed) return fail();
        if (match && (descriptor === null || size > 16 * 1024 * 1024 || Number(match[1]) > 64 * 1024 ** 3))
          return fail(409);
        if (match) {
          let offset = Number(match[1]);
          for await (const chunk of req) {
            if (descriptor === null) throw Error('Sealed output');
            let i = 0;
            while (i < chunk.length) {
              const count = fs.writeSync(descriptor, chunk, i, chunk.length - i, offset);
              if (!count) throw Error('Disk write failed');
              i += count;
              offset += count;
            }
          }
        } else
          await pipeline(req, fs.createWriteStream(path.join(work, key), { flags: 'wx', mode: 0o600 }));
        res.writeHead(204);
        res.end();
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method!)) return fail(405);
      if (key === '') {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; script-src 'self'; connect-src 'self'; font-src data:; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'",
        );
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><meta charset="utf-8"><script src="renderer.js"></script>');
        return;
      }
      if (key === 'renderer.js') {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.end(script);
        return;
      }
      const source = !output && key === 'movie' && descriptor === null ? movie : files.get(key);
      if (!source) return fail();
      const length = fs.statSync(source).size;
      const range = req.headers.range;
      const match = range && /^bytes=(\d+)-(\d*)$/.exec(range);
      if (range && !match) return fail(416);
      const start = match ? Number(match[1]) : 0;
      const end = match && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1;
      if (!Number.isSafeInteger(start) || start < 0 || start > end || !Number.isSafeInteger(end))
        return fail(416);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', end - start + 1);
      res.setHeader('Content-Type', 'application/octet-stream');
      if (match) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + length);
      res.writeHead(match ? 206 : 200);
      if (req.method === 'HEAD') res.end();
      else await pipeline(fs.createReadStream(source, { start, end }), res);
    } catch {
      if (!res.writableEnded) fail(500);
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
  } catch (e) {
    seal();
    throw e;
  }
  const a = server.address();
  if (!a || typeof a === 'string') throw Error('No private renderer port');
  host = '127.0.0.1:' + a.port;
  return {
    url: 'http://' + host + token,
    reset,
    seal,
    close: () => {
      server.close();
      server.closeAllConnections();
      seal();
    },
  };
}
export function allowedFiles(dir: string, files: string[]) {
  const map = new Map<string, string>();
  for (const name of new Set(files.filter(Boolean))) map.set('frame/' + name, safeMedia(dir, name));
  return map;
}
