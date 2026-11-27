import { app } from './app.js';
import { config } from './config.js';
import { assertDatabaseRole } from './db.js';
import { logger } from './logger.js';

await assertDatabaseRole();
app.listen(config.port, () => {
  logger.info({ port: config.port }, 'LoyaltyAI API listening');
});
