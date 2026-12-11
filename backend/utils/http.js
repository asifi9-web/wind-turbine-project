import mongoose from 'mongoose';
import { ActivityLog } from '../models/index.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const validate = (schema, data) => {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, `${issue.path.join('.') || 'request'}: ${issue.message}`);
  }
  return result.data;
};

/** Fetch a document that belongs to the signed-in user, or answer 404. */
export const owned = async (Model, id, req) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Not found');
  const doc = await Model.findOne({ _id: id, user: req.user.id });
  if (!doc) throw new HttpError(404, 'Not found');
  return doc;
};

export const log = (req, action, detail = '') =>
  ActivityLog.create({ user: req.user.id, action, detail }).catch((e) => console.error(e.message));
