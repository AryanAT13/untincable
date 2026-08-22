import { buildApp } from './app.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { startEmailWorker } from './modules/notifications/queue.js';

const app = await buildApp();
const stopEmailWorker = startEmailWorker(app.log);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} received, shutting down`);
    stopEmailWorker();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err, 'failed to start server');
  process.exit(1);
}
