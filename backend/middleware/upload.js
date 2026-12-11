import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import { HttpError } from '../utils/http.js';

export const upload = multer({
  storage: multer.diskStorage({
    destination: env.uploadDir,
    // The client's file name is never used on disk.
    filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.csv`),
  }),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) =>
    /\.csv$/i.test(file.originalname) ? cb(null, true) : cb(new HttpError(400, 'Only .csv files are accepted')),
}).single('file');
