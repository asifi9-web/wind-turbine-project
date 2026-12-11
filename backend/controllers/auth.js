import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { ActivityLog, User } from '../models/index.js';
import { HttpError, log, validate } from '../utils/http.js';

const email = z.string().trim().toLowerCase().email();
const password = z.string().min(8, 'Use at least 8 characters').max(72);
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, settings: u.settings, createdAt: u.createdAt });
const session = (user) => ({
  token: jwt.sign({ sub: user.id }, env.jwtSecret, { expiresIn: '12h' }),
  user: publicUser(user),
});

export async function register(req, res) {
  const data = validate(z.object({ name: z.string().trim().min(2).max(80), email, password }), req.body);
  if (await User.exists({ email: data.email })) throw new HttpError(409, 'That email is already registered');
  const user = await User.create({ name: data.name, email: data.email, passwordHash: await bcrypt.hash(data.password, 12) });
  res.status(201).json(session(user));
}

export async function login(req, res) {
  const data = validate(z.object({ email, password: z.string().min(1).max(72) }), req.body);
  const user = await User.findOne({ email: data.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) {
    throw new HttpError(401, 'Email or password is incorrect');
  }
  res.json(session(user));
}

export const profile = (req, res) => res.json(publicUser(req.user));

export async function updateProfile(req, res) {
  const data = validate(z.object({
    name: z.string().trim().min(2).max(80).optional(),
    settings: z.object({
      theme: z.enum(['light', 'dark']),
      zThreshold: z.number().min(1).max(20),
      ratioThreshold: z.number().min(0.05).max(0.99),
      minDuration: z.number().int().min(2).max(1000),
    }).partial().optional(),
  }), req.body);
  if (data.name) req.user.name = data.name;
  for (const [key, value] of Object.entries(data.settings || {})) req.user.settings[key] = value;
  await req.user.save();
  await log(req, 'profile.update');
  res.json(publicUser(req.user));
}

export async function changePassword(req, res) {
  const data = validate(z.object({ current: z.string().min(1), next: password }), req.body);
  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!(await bcrypt.compare(data.current, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect');
  user.passwordHash = await bcrypt.hash(data.next, 12);
  await user.save();
  await log(req, 'password.change');
  res.json({ ok: true });
}

export async function activity(req, res) {
  res.json(await ActivityLog.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(50));
}
