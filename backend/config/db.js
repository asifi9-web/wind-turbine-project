import mongoose from 'mongoose';
import { env } from './env.js';

mongoose.set('strictQuery', true);
mongoose.set('sanitizeFilter', false);

export const connectDb = () => mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 8000 });
