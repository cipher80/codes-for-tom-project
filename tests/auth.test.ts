import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, signupTestUser, type TestContext } from './helpers/testApp';

describe('Auth, Health & User APIs (/auth/*, /user, /health)', () => {
  let ctx: TestContext;

  beforeEach(() => {
    ctx = createTestContext();
  });

  it('GET /health returns 200 when Postgres & Firestore are up, and 503 when degraded', async () => {
    const healthy = await request(ctx.app).get('/health');
    expect(healthy.status).toBe(200);
    expect(healthy.body).toEqual({
      success: true,
      status: 'ok',
      checks: { postgres: 'up', firestore: 'up' },
    });

    ctx.healthState.firestore = false;
    const degraded = await request(ctx.app).get('/health');
    expect(degraded.status).toBe(503);
    expect(degraded.body).toEqual({
      success: false,
      status: 'degraded',
      checks: { postgres: 'up', firestore: 'down' },
    });
  });

  it('POST /auth/signup registers a user with dummy data, hashes password, and commits transaction', async () => {
    const res = await request(ctx.app).post('/auth/signup').send({
      name: 'Alice Johnson',
      email: 'ALICE@Example.com',
      password: 'Password123!',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe('alice@example.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.token).toBeTypeOf('string');
    expect(ctx.txManager.commitCount).toBe(1);
  });

  it('POST /auth/signup rejects invalid payload with Zod validation errors', async () => {
    const res = await request(ctx.app).post('/auth/signup').send({
      name: 'A',
      email: 'bad-email',
      password: '123',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('POST /auth/signup rejects duplicate email and rolls back transaction', async () => {
    await signupTestUser(ctx.app, 'Alice', 'alice@example.com');

    const dup = await request(ctx.app).post('/auth/signup').send({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'Password123!',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    expect(ctx.txManager.rollbackCount).toBe(1);
  });

  it('POST /auth/login issues a new JWT for valid credentials and rejects wrong password', async () => {
    await signupTestUser(ctx.app, 'Bob', 'bob@example.com');

    const badLogin = await request(ctx.app).post('/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(ctx.app).post('/auth/login').send({
      email: 'bob@example.com',
      password: 'Password123!',
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.data.token).toBeTypeOf('string');
  });

  it('GET /auth/me & GET /user require mandatory JWT auth and paginate users', async () => {
    const unauthMe = await request(ctx.app).get('/auth/me');
    expect(unauthMe.status).toBe(401);

    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    await signupTestUser(ctx.app, 'Bob', 'bob@example.com');
    await signupTestUser(ctx.app, 'Charlie', 'charlie@example.com');

    const meRes = await request(ctx.app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.id).toBe(alice.user.id);

    const page1 = await request(ctx.app)
      .get('/user?limit=1&offset=0')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.users).toHaveLength(1);
    expect(page1.body.data.total).toBe(2);
    expect(page1.body.data.limit).toBe(1);
    expect(page1.body.data.offset).toBe(0);

    const page2 = await request(ctx.app)
      .get('/user?limit=1&offset=1')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.users).toHaveLength(1);
    expect(page2.body.data.users[0].id).not.toBe(page1.body.data.users[0].id);
  });

  it('POST /auth/logout revokes session and cleanupExpiredSessions prunes revoked/expired rows', async () => {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');

    const logoutRes = await request(ctx.app)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(logoutRes.status).toBe(200);
    expect(ctx.socketSpy.disconnectedSessions).toHaveLength(1);

    const afterLogout = await request(ctx.app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterLogout.status).toBe(401);

    const deletedCount = await ctx.authService.cleanupExpiredSessions(
      new Date(Date.now() + 60_000)
    );
    expect(deletedCount).toBe(1);
  });

  it('enforces rate limiting on auth endpoints when enabled', async () => {
    const rateCtx = createTestContext({ enableRateLimiting: true });
    let hitRateLimit = false;

    for (let i = 0; i < 35; i += 1) {
      const res = await request(rateCtx.app).post('/auth/login').send({
        email: 'nobody@example.com',
        password: 'WrongPassword!',
      });
      if (res.status === 429) {
        hitRateLimit = true;
        expect(res.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
        break;
      }
    }

    expect(hitRateLimit).toBe(true);
  });
});
