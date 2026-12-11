import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { env } from './config/env.js';
import { router } from './routes/index.js';

export const app = express();
app.use(helmet());
app.use(cors({ origin: env.clientOrigin }));
app.use(express.json({ limit: '200kb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api', router);
app.use((_req, res) => res.status(404).json({ message: 'Not found' }));
app.use((error, _req, res, _next) => {
  let status = error.status || 500;
  let { message } = error;
  if (error instanceof multer.MulterError) {
    status = 400;
    if (error.code === 'LIMIT_FILE_SIZE') message = `The file is larger than ${env.maxUploadMb} MB`;
  } else if (error.name === 'ValidationError') status = 400;
  if (status >= 500) console.error(error);
  if (status === 500) message = 'Something went wrong on the server';
  res.status(status).json({ message });
});
