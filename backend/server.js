import { app } from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';

try {
  await connectDb();
} catch (error) {
  console.error(`Could not connect to MongoDB: ${error.message}`);
  process.exit(1);
}
app.listen(env.port, () => console.log(`API listening on http://localhost:${env.port}`));
