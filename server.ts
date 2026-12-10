import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import multer from 'multer';

const PORT = Number(process.env.PORT) || 3000;
const MAX_FILE_SIZE = 104857600; // 100 MB
const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
const TOKEN_REGEX = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
const UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const FILE_NAME_REGEX = /^[a-zA-Z0-9._-]{1,200}$/;

const SAFE_INLINE_IMAGES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

interface FirebaseAppletConfig {
  projectId: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf8')
) as FirebaseAppletConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

interface AuthedRequest extends Request {
  verifiedUid?: string;
  shareTokenParam?: string;
}

function resolveSafeUploadPath(
  uid: string,
  shareToken: string,
  storedName?: string
): string | null {
  if (!UID_REGEX.test(uid) || !TOKEN_REGEX.test(shareToken)) {
    return null;
  }
  const target = storedName
    ? path.resolve(UPLOADS_ROOT, uid, shareToken, storedName)
    : path.resolve(UPLOADS_ROOT, uid, shareToken);

  if (storedName && !FILE_NAME_REGEX.test(storedName)) {
    return null;
  }
  if (!target.startsWith(UPLOADS_ROOT + path.sep)) {
    return null;
  }
  return target;
}

async function requireVerifiedFirebaseUser(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticación requerido.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Token de autenticación vacío.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid || !UID_REGEX.test(decoded.uid)) {
      res.status(403).json({ error: 'UID inválido.' });
      return;
    }
    if (decoded.email_verified !== true) {
      res.status(403).json({ error: 'Cuenta de correo no verificada.' });
      return;
    }
    req.verifiedUid = decoded.uid;
    next();
  } catch (err) {
    console.error('Firebase token verification failed:', err);
    res.status(401).json({ error: 'Sesión inválida o expirada.' });
  }
}

function validateUploadHeader(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const rawToken = String(req.headers['x-share-token'] || '').trim().toLowerCase();
  if (!TOKEN_REGEX.test(rawToken)) {
    res.status(400).json({ error: 'Token de sala inválido.' });
    return;
  }
  req.shareTokenParam = rawToken;
  next();
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const authedReq = req as AuthedRequest;
    const uid = authedReq.verifiedUid || '';
    const token = authedReq.shareTokenParam || '';
    const dir = resolveSafeUploadPath(uid, token);
    if (!dir) {
      cb(new Error('Ruta de destino inválida.'), '');
      return;
    }
    fs.mkdir(dir, { recursive: true }, (err) => {
      cb(err, dir);
    });
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 16);
    const unique = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  app.post(
    '/api/files/upload',
    requireVerifiedFirebaseUser,
    validateUploadHeader,
    (req: AuthedRequest, res: Response) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err) {
          if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'El archivo supera el límite de 100 MB.' });
            return;
          }
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Error al procesar el archivo.',
          });
          return;
        }

        const file = req.file;
        const uid = req.verifiedUid;
        const shareToken = req.shareTokenParam;

        if (!file || !uid || !shareToken) {
          res.status(400).json({ error: 'No se recibió ningún archivo.' });
          return;
        }

        const storedName = file.filename;
        const fileUrl = `/api/files/${encodeURIComponent(uid)}/${encodeURIComponent(
          shareToken
        )}/${encodeURIComponent(storedName)}`;
        const storagePath = `${uid}/${shareToken}/${storedName}`;

        res.status(201).json({
          fileUrl,
          storagePath,
          fileName: (file.originalname || storedName).slice(0, 255),
          mimeType: (file.mimetype || 'application/octet-stream').slice(0, 128),
          fileSize: file.size,
        });
      });
    }
  );

  app.get('/api/files/:uid/:shareToken/:storedName', async (req: Request, res: Response) => {
    const uid = String(req.params.uid || '');
    const shareToken = String(req.params.shareToken || '');
    const storedName = String(req.params.storedName || '');
    const forceDownload = req.query.download === '1';

    const filePath = resolveSafeUploadPath(uid, shareToken, storedName);
    if (!filePath) {
      res.status(400).json({ error: 'Ruta de archivo inválida.' });
      return;
    }

    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
    } catch {
      res.status(404).json({ error: 'Archivo no encontrado.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const ext = path.extname(storedName).toLowerCase();
    const inferredMime =
      ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
        ? 'image/gif'
        : 'application/octet-stream';

    if (forceDownload || !SAFE_INLINE_IMAGES.has(inferredMime)) {
      const requestedName =
        typeof req.query.name === 'string' && req.query.name.trim()
          ? req.query.name.replace(/["\r\n\\/]/g, '_').slice(0, 180)
          : storedName;
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${requestedName}"`
      );
    } else {
      res.setHeader('Content-Disposition', 'inline');
    }

    res.sendFile(filePath);
  });

  app.delete(
    '/api/files/:uid/:shareToken/:storedName',
    requireVerifiedFirebaseUser,
    async (req: AuthedRequest, res: Response) => {
      const uid = String(req.params.uid || '');
      const shareToken = String(req.params.shareToken || '');
      const storedName = String(req.params.storedName || '');

      if (req.verifiedUid !== uid) {
        res.status(403).json({ error: 'Solo el propietario puede eliminar este archivo.' });
        return;
      }

      const filePath = resolveSafeUploadPath(uid, shareToken, storedName);
      if (!filePath) {
        res.status(400).json({ error: 'Ruta de archivo inválida.' });
        return;
      }

      try {
        await fs.promises.unlink(filePath);
      } catch (err) {
        const nodeErr = err as NodeJS.ErrnoException;
        if (nodeErr.code !== 'ENOENT') {
          res.status(500).json({ error: 'No se pudo eliminar el archivo.' });
          return;
        }
      }

      res.status(200).json({ ok: true });
    }
  );

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`A LA PC server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
