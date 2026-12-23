import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, signupTestUser, type TestContext } from './helpers/testApp';

describe('Chat & Group Management APIs (/chat/*, /user/:userId/chats)', () => {
  let ctx: TestContext;

  beforeEach(() => {
    ctx = createTestContext();
  });

  it('POST /chat/create requires auth and validates UUIDs with Zod', async () => {
    const unauth = await request(ctx.app).post('/chat/create').send({
      userAId: '11111111-1111-4111-8111-111111111111',
      userBId: '22222222-2222-4222-8222-222222222222',
    });
    expect(unauth.status).toBe(401);

    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const invalid = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: 'bad-id', userBId: alice.user.id });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /chat/create creates 1:1 chat once and returns same chatId on reversed pair', async () => {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const bob = await signupTestUser(ctx.app, 'Bob', 'bob@example.com');

    const createRes = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: alice.user.id, userBId: bob.user.id });

    expect(createRes.status).toBe(201);
    const chatId = createRes.body.chatId as string;
    expect(createRes.body.data.created).toBe(true);
    expect(ctx.socketSpy.events.filter((e) => e.event === 'chat:created')).toHaveLength(2);
    expect(ctx.socketSpy.joinedChats).toHaveLength(1);

    const getRes = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userAId: bob.user.id, userBId: alice.user.id });

    expect(getRes.status).toBe(200);
    expect(getRes.body.chatId).toBe(chatId);
    expect(getRes.body.data.created).toBe(false);
  });

  it('POST /chat/create compensates PostgreSQL chat when Firestore initialization fails', async () => {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const bob = await signupTestUser(ctx.app, 'Bob', 'bob@example.com');
    const charlie = await signupTestUser(ctx.app, 'Charlie', 'charlie@example.com');

    const selfChat = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: alice.user.id, userBId: alice.user.id });
    expect(selfChat.status).toBe(400);

    const missingUser = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        userAId: alice.user.id,
        userBId: '99999999-9999-4999-8999-999999999999',
      });
    expect(missingUser.status).toBe(404);

    const nonParticipant = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${charlie.token}`)
      .send({ userAId: alice.user.id, userBId: bob.user.id });
    expect(nonParticipant.status).toBe(403);

    ctx.messageRepo.failNextEnsureChat = true;
    const firestoreFail = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: alice.user.id, userBId: bob.user.id });
    expect(firestoreFail.status).toBe(500);

    const chatsAfterFailure = await ctx.chatRepo.listUserChats(alice.user.id);
    expect(chatsAfterFailure).toHaveLength(0);
  });

  it('GET /user/:userId/chats lists chats with memberIds for self and forbids viewing others', async () => {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const bob = await signupTestUser(ctx.app, 'Bob', 'bob@example.com');

    await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: alice.user.id, userBId: bob.user.id });

    const forbidden = await request(ctx.app)
      .get(`/user/${bob.user.id}/chats`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(forbidden.status).toBe(403);

    const ownChats = await request(ctx.app)
      .get(`/user/${alice.user.id}/chats`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(ownChats.status).toBe(200);
    expect(ownChats.body.data.chats).toHaveLength(1);
    expect(ownChats.body.data.chats[0].memberIds).toEqual(
      expect.arrayContaining([alice.user.id, bob.user.id])
    );
  });

  it('Bonus: manages group chats, transfers admin role when sole admin leaves, and deletes empty group', async () => {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const bob = await signupTestUser(ctx.app, 'Bob', 'bob@example.com');
    const charlie = await signupTestUser(ctx.app, 'Charlie', 'charlie@example.com');

    const groupRes = await request(ctx.app)
      .post('/chat/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Backend Engineering', memberIds: [bob.user.id] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.chatId as string;

    const nonAdminAdd = await request(ctx.app)
      .post(`/chat/${groupId}/members`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ memberIds: [charlie.user.id] });
    expect(nonAdminAdd.status).toBe(403);

    const adminAdd = await request(ctx.app)
      .post(`/chat/${groupId}/members`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ memberIds: [charlie.user.id] });
    expect(adminAdd.status).toBe(200);
    expect(adminAdd.body.data.chat.memberIds).toContain(charlie.user.id);
    expect(ctx.socketSpy.events.some((e) => e.event === 'chat:members_added')).toBe(true);

    const adminLeaves = await request(ctx.app)
      .delete(`/chat/${groupId}/members/${alice.user.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(adminLeaves.status).toBe(200);
    expect(adminLeaves.body.data.promotedAdminId).toBe(bob.user.id);
    expect(ctx.socketSpy.events.some((e) => e.event === 'chat:admin_transferred')).toBe(true);

    const bobRemovesCharlie = await request(ctx.app)
      .delete(`/chat/${groupId}/members/${charlie.user.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobRemovesCharlie.status).toBe(200);
    expect(bobRemovesCharlie.body.data.chat.memberIds).toEqual([bob.user.id]);

    const lastMemberLeaves = await request(ctx.app)
      .delete(`/chat/${groupId}/members/${bob.user.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(lastMemberLeaves.status).toBe(200);
    expect(lastMemberLeaves.body.data.deletedGroup).toBe(true);
    expect(await ctx.chatRepo.findById(groupId)).toBeNull();
  });
});
