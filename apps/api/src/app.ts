import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler } from './http.js';
import { router } from './routes.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);
app.use(helmet());
app.use(cors({ origin: config.webOrigin, credentials: false }));
app.use('/api/v1/webhooks/whatsapp', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1', router);
app.use(errorHandler);
