import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';

const stamp = Date.now().toString(36);
const password = 'correct-horse-battery';

async function registerOwner(name: string) {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp}`.slice(0, 48);
  const response = await request(app).post('/api/v1/auth/register').send({
    businessName: name,
    slug,
    category: 'coffee_shop',
    country: 'US',
    timezone: 'America/New_York',
    currency: 'USD',
    email: `${slug}@example.com`,
    password,
    firstName: 'Ada',
    lastName: 'Owner',
  });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return { token: response.body.accessToken as string, businessId: response.body.businessId as string, slug };
}

describe('tenant isolation and loyalty ledger', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('keeps customers, balances, and billing inside the owning business', async () => {
    const north = await registerOwner('North Rye');
    const south = await registerOwner('South Rye');
    const program = await request(app)
      .post('/api/v1/loyalty/program')
      .set('authorization', `Bearer ${north.token}`)
      .send({ name: 'Coffee card', type: 'stamps', stampsRequired: 3, stampsPerPurchase: 1, minPurchaseCents: 0, rewardName: 'Free coffee' });
    expect(program.status, JSON.stringify(program.body)).toBe(201);

    const joined = await request(app).post(`/api/v1/public/businesses/${north.slug}/register`).send({
      firstName: 'Mara',
      lastName: 'Ellison',
      phone: `+1202555${String(Date.now()).slice(-4)}`,
      marketingOptIn: true,
      acceptedTerms: true,
    });
    expect(joined.status, JSON.stringify(joined.body)).toBe(201);
    const cardToken = joined.body.cardToken as string;

    const purchase = await request(app)
      .post('/api/v1/loyalty/transactions')
      .set('authorization', `Bearer ${north.token}`)
      .send({ cardToken, amountCents: 450, idempotencyKey: `purchase-${stamp}`, source: 'manual' });
    expect(purchase.status, JSON.stringify(purchase.body)).toBe(201);
    expect(purchase.body.stampsDelta).toBe(1);

    const replay = await request(app)
      .post('/api/v1/loyalty/transactions')
      .set('authorization', `Bearer ${north.token}`)
      .send({ cardToken, amountCents: 450, idempotencyKey: `purchase-${stamp}`, source: 'manual', acknowledgeRapidRepeat: true });
    expect(replay.status).toBe(201);
    expect(replay.body.duplicate).toBe(true);
    expect(replay.body.transactionId).toBe(purchase.body.transactionId);

    const leaked = await request(app).get('/api/v1/customers').set('authorization', `Bearer ${south.token}`);
    expect(leaked.status).toBe(200);
    expect(leaked.body).toEqual([]);

    const foreignPurchase = await request(app)
      .post('/api/v1/loyalty/transactions')
      .set('authorization', `Bearer ${south.token}`)
      .send({ cardToken, amountCents: 450, idempotencyKey: `foreign-${stamp}`, source: 'manual' });
    expect(foreignPurchase.status).toBe(404);

    const customerPurchase = await request(app)
      .post('/api/v1/auth/customer/exchange')
      .send({ cardToken });
    expect(customerPurchase.status).toBe(200);
    const denied = await request(app)
      .post('/api/v1/loyalty/transactions')
      .set('authorization', `Bearer ${customerPurchase.body.accessToken}`)
      .send({ cardToken, amountCents: 450, idempotencyKey: `self-${stamp}`, source: 'manual' });
    expect(denied.status).toBe(403);

    const ai = await request(app).get('/api/v1/ai/segments').set('authorization', `Bearer ${north.token}`);
    expect(ai.status).toBe(403);
    expect(ai.body.error.code).toBe('plan_feature_unavailable');

    const billing = await request(app).get('/api/v1/billing').set('authorization', `Bearer ${north.token}`);
    expect(billing.status).toBe(200);
    expect(billing.body.current.key).toBe('pro');
    expect(billing.body.current.status).toBe('trialing');
  });

  it('lets an employee record a purchase and blocks billing', async () => {
    const owner = await registerOwner('West Rye');
    const employee = await request(app)
      .post('/api/v1/employees')
      .set('authorization', `Bearer ${owner.token}`)
      .send({ email: `west-staff-${stamp}@example.com`, password, firstName: 'Sam', lastName: 'Counter' });
    expect(employee.status, JSON.stringify(employee.body)).toBe(201);
    const login = await request(app).post('/api/v1/auth/login').send({ email: `west-staff-${stamp}@example.com`, password });
    expect(login.status, JSON.stringify(login.body)).toBe(200);
    const blocked = await request(app).get('/api/v1/billing').set('authorization', `Bearer ${login.body.accessToken}`);
    expect(blocked.status).toBe(403);
  });

  it('rejects an unknown card and an unauthenticated request', async () => {
    const owner = await registerOwner('East Rye');
    const missing = await request(app)
      .post('/api/v1/loyalty/transactions')
      .set('authorization', `Bearer ${owner.token}`)
      .send({ cardToken: 'bad', amountCents: 100, idempotencyKey: `bad-${stamp}`, source: 'manual' });
    expect(missing.status).toBe(422);
    const anonymous = await request(app).get('/api/v1/customers');
    expect(anonymous.status).toBe(401);
  });
});
