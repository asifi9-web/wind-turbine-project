import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.resolve(root, '../.env'), quiet: true });
const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name} (see .env.example)`);
  return value;
};

const storageDir = path.resolve(root, process.env.STORAGE_DIR || '../storage');
fs.mkdirSync(path.join(storageDir, 'uploads'), { recursive: true });

export const env = {
  port: Number(process.env.PORT || 5000),
  mongoUri: required('MONGODB_URI'),
  jwtSecret: required('JWT_SECRET'),
  mlUrl: process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000',
  mlKey: required('ML_API_KEY'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 50),
  storageDir,
  uploadDir: path.join(storageDir, 'uploads'),
};
