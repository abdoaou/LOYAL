import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { config } from './config.js';
import { assertDatabaseRole, getWorkerPool, withContext } from './db.js';
import { processOutbox } from './delivery.js';
import { logger } from './logger.js';
import { evaluateScheduled } from './services/growthService.js';
import { recomputeIntelligence } from './services/readService.js';

await assertDatabaseRole(getWorkerPool());

let lastIntelligence = 0;

async function tick(includeIntelligence: boolean) {
  const businesses = await getWorkerPool().query<{ id: string }>('SELECT id FROM app_private.list_active_business_ids()');
  for (const business of businesses.rows) {
    await withContext({ businessId: business.id, actorRole: 'system' }, async (client) => {
      await evaluateScheduled(client, business.id);
      if (includeIntelligence) await recomputeIntelligence(client, business.id);
    }, getWorkerPool());
  }
  const sent = await processOutbox();
  logger.info({ businesses: businesses.rowCount, sent, includeIntelligence }, 'Worker tick');
}

async function cycle() {
  const includeIntelligence = Date.now() - lastIntelligence > 60 * 60 * 1000;
  if (includeIntelligence) lastIntelligence = Date.now();
  await tick(includeIntelligence);
}

if (config.redisUrl) {
  const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue('loyalty-maintenance', { connection });
  await queue.add('tick', {}, { repeat: { every: 60_000 }, jobId: 'loyalty-maintenance', removeOnComplete: 20 });
  new Worker('loyalty-maintenance', () => cycle(), { connection });
  logger.info('BullMQ maintenance worker connected');
} else {
  logger.warn('REDIS_URL is not set. The worker is using the Postgres queue and a one-minute timer.');
}

setInterval(() => {
  cycle().catch((error) => logger.error({ err: error }, 'Worker tick failed'));
}, 60_000);

cycle().catch((error) => logger.error({ err: error }, 'Initial worker tick failed'));
