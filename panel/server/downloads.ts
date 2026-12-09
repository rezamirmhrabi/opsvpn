/**
 * App files for the website's download section, uploaded in the panel.
 *
 *   PUT    /api/site/files/:platform?name=…&version=…   raw file body (admin)
 *   DELETE /api/site/files/:platform                     (admin)
 *   GET    /api/app/v1/download/:platform                public download (Range supported)
 *
 * Files live in DATA_DIR/downloads/<platform>/<sha256>.<ext>; data.json keeps the name,
 * size, hash and version. The landing site proxies /api/app/*, so the link works there.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { PLATFORMS, type Platform, type Store } from './store.js';

interface Deps {
  store: Store;
  audit: (req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) => void;
  error: (status: number, message: string) => Error;
}

const MAX_BYTES = 600 * 1024 * 1024;
const EXTENSIONS: Record<Platform, string[]> = {
  android: ['apk'],
  ios: ['ipa'],
  windows: ['exe', 'msi', 'msix', 'zip'],
  macos: ['dmg', 'pkg', 'zip'],
  chrome: ['zip', 'crx'],
  firefox: ['xpi', 'zip'],
};
const MIME: Record<string, string> = {
  apk: 'application/vnd.android.package-archive',
  xpi: 'application/x-xpinstall',
  crx: 'application/x-chrome-extension',
  zip: 'application/zip',
  dmg: 'application/x-apple-diskimage',
  msi: 'application/x-msi',
};

const isPlatform = (p: string): p is Platform => (PLATFORMS as string[]).includes(p);
const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]{2,5})$/)?.[1] || '').toLowerCase();

export function registerDownloads(app: FastifyInstance, { store, audit, error }: Deps) {
  const root = path.join(store.dir, 'downloads');
  const fileFor = (p: Platform) => {
    const f = store.files[p];
    return f ? path.join(root, p, `${f.sha256}.${extOf(f.name)}`) : null;
  };

  // Raw uploads: hand the request stream to the route instead of buffering it (no body limit).
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

  app.put<{ Params: { platform: string }; Querystring: { name?: string; version?: string } }>(
    '/api/site/files/:platform',
    async (req) => {
      const platform = req.params.platform;
      if (!isPlatform(platform)) throw error(404, 'Unknown platform');
      const name = path.basename(String(req.query.name || '')).replace(/[^A-Za-z0-9._ ()+-]/g, '_').slice(0, 100);
      const ext = extOf(name);
      if (!EXTENSIONS[platform].includes(ext)) {
        throw error(400, `For ${platform} upload a ${EXTENSIONS[platform].map((e) => `.${e}`).join(' / ')} file`);
      }
      const version = String(req.query.version || '').trim().slice(0, 32);
      if (version && !/^[A-Za-z0-9.+_ -]+$/.test(version)) throw error(400, 'Version: letters, digits and . + - _');
      const body = req.body as Readable | undefined;
      if (!body || typeof (body as Readable).pipe !== 'function') throw error(400, 'Send the file as application/octet-stream');
      const declared = Number(req.headers['content-length'] || 0);
      if (declared > MAX_BYTES) throw error(413, 'The file is larger than 600 MB');

      const dir = path.join(root, platform);
      fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
      const tmp = path.join(dir, `.upload-${crypto.randomBytes(6).toString('hex')}`);
      const hash = crypto.createHash('sha256');
      let size = 0;
      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          size += chunk.length;
          if (size > MAX_BYTES) return cb(error(413, 'The file is larger than 600 MB'));
          hash.update(chunk);
          cb(null, chunk);
        },
      });
      try {
        await pipeline(body, meter, fs.createWriteStream(tmp, { mode: 0o644 }));
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        throw e instanceof Error && 'status' in e ? e : error(400, 'The upload was interrupted');
      }
      if (size < 1024) {
        fs.rmSync(tmp, { force: true });
        throw error(400, 'This file is empty or too small');
      }
      const sha256 = hash.digest('hex');
      const old = fileFor(platform);
      fs.renameSync(tmp, path.join(dir, `${sha256}.${ext}`));
      store.setFile(platform, { name, size, sha256, version, uploadedAt: new Date().toISOString() });
      const now = fileFor(platform);
      if (old && old !== now) fs.rmSync(old, { force: true });
      audit(req, 'site.file.upload', platform, true, `${name} ${size} bytes`);
      return { files: store.files };
    },
  );

  app.delete<{ Params: { platform: string } }>('/api/site/files/:platform', async (req) => {
    const platform = req.params.platform;
    if (!isPlatform(platform)) throw error(404, 'Unknown platform');
    const f = fileFor(platform);
    if (f) fs.rmSync(f, { force: true });
    store.setFile(platform, null);
    audit(req, 'site.file.delete', platform, true);
    return { files: store.files };
  });

  app.get('/api/site/files', async () => ({ files: store.files }));

  app.route<{ Params: { platform: string } }>({
    method: ['GET', 'HEAD'],
    url: '/api/app/v1/download/:platform',
    handler: async (req, reply) => {
      const platform = req.params.platform;
      const meta = isPlatform(platform) ? store.files[platform] : undefined;
      const file = isPlatform(platform) ? fileFor(platform) : null;
      if (!meta || !file || !fs.existsSync(file)) throw error(404, 'This app is not available yet');
      const size = fs.statSync(file).size;
      const ext = extOf(meta.name);
      reply.header('Content-Type', MIME[ext] || 'application/octet-stream');
      reply.header('Content-Disposition', `attachment; filename="${meta.name.replace(/"/g, '')}"`);
      reply.header('Accept-Ranges', 'bytes');
      reply.header('Cache-Control', 'public, max-age=300');
      reply.header('ETag', `"${meta.sha256}"`);
      reply.header('X-Content-Type-Options', 'nosniff');
      const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      if (range && (range[1] || range[2])) {
        let start = range[1] ? Number(range[1]) : size - Number(range[2]);
        let end = range[1] && range[2] ? Number(range[2]) : size - 1;
        start = Math.max(0, start);
        end = Math.min(size - 1, end);
        if (start > end) {
          reply.header('Content-Range', `bytes */${size}`);
          return reply.code(416).send();
        }
        reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`).header('Content-Length', end - start + 1);
        return req.method === 'HEAD' ? reply.send() : reply.send(fs.createReadStream(file, { start, end }));
      }
      reply.header('Content-Length', size);
      return req.method === 'HEAD' ? reply.send() : reply.send(fs.createReadStream(file));
    },
  });
}

/** What the public site endpoint says about the uploaded files. */
export function publicFiles(store: Store) {
  const out: Partial<Record<Platform, { url: string; name: string; size: number; version: string }>> = {};
  for (const p of PLATFORMS) {
    const f = store.files[p];
    if (f) out[p] = { url: `/api/app/v1/download/${p}`, name: f.name, size: f.size, version: f.version };
  }
  return out;
}
