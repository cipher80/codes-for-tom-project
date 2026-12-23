import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, signupTestUser, type TestContext } from './helpers/testApp';

describe('Message, Read Receipt, Last Seen & Bonus Edit/Delete APIs', () => {
  let ctx: TestContext;

  beforeEach(() => {
    ctx = createTestContext();
  });

  async function setupChatWithTwoUsers() {
    const alice = await signupTestUser(ctx.app, 'Alice', 'alice@example.com');
    const bob = await signupTestUser(ctx.app, 'Bob', 'bob@example.com');
    const outsider = await signupTestUser(ctx.app, 'Outsider', 'outsider@example.com');

    const chatRes = await request(ctx.app)
      .post('/chat/create')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userAId: alice.user.id, userBId: bob.user.id });

    return {
      alice,
      bob,
      outsider,
      chatId: chatRes.body.chatId as string,
    };
  }

  it('POST /chat/:chatId/message/send validates membership, senderId match, non-empty text, and emits sockets', async () => {
    const { alice, bob, outsider, chatId } = await setupChatWithTwoUsers();

    const emptyRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: '   ' });
    expect(emptyRes.status).toBe(400);

    const spoofRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: bob.user.id, text: 'Spoofed' });
    expect(spoofRes.status).toBe(403);

    const outsiderRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ senderId: outsider.user.id, text: 'Intruder' });
    expect(outsiderRes.status).toBe(403);

    const sendRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: 'Hello Bob!' });
    expect(sendRes.status).toBe(201);
    expect(sendRes.body.data.message.text).toBe('Hello Bob!');
    expect(ctx.socketSpy.events.some((e) => e.event === 'message:new')).toBe(true);
    expect(ctx.socketSpy.events.some((e) => e.event === 'chat:updated')).toBe(true);
  });

  it('GET /chat/:chatId/messages orders messages chronologically and supports limit + cursor pagination', async () => {
    const { alice, bob, outsider, chatId } = await setupChatWithTwoUsers();

    for (const text of ['Msg 1', 'Msg 2', 'Msg 3', 'Msg 4']) {
      await request(ctx.app)
        .post(`/chat/${chatId}/message/send`)
        .set('Authorization', `Bearer ${alice.token}`)
        .send({ senderId: alice.user.id, text });
    }

    const outsiderGet = await request(ctx.app)
      .get(`/chat/${chatId}/messages?limit=50`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderGet.status).toBe(403);

    const page1 = await request(ctx.app)
      .get(`/chat/${chatId}/messages?limit=2`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.messages.map((m: { text: string }) => m.text)).toEqual([
      'Msg 3',
      'Msg 4',
    ]);
    expect(page1.body.data.nextCursor).toBeTypeOf('string');

    const page2 = await request(ctx.app)
      .get(`/chat/${chatId}/messages?limit=2&cursor=${page1.body.data.nextCursor}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.messages.map((m: { text: string }) => m.text)).toEqual([
      'Msg 1',
      'Msg 2',
    ]);
    expect(page2.body.data.nextCursor).toBeNull();
  });

  it('POST /chat/:chatId/message/:messageId/read updates read receipt, emits socket, and validates message existence', async () => {
    const { alice, bob, chatId } = await setupChatWithTwoUsers();

    const mRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: 'Please read this' });
    const messageId = mRes.body.data.message.id as string;

    const missingMsg = await request(ctx.app)
      .post(`/chat/${chatId}/message/99999999-9999-4999-8999-999999999999/read`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: bob.user.id });
    expect(missingMsg.status).toBe(404);

    const readRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/${messageId}/read`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: bob.user.id });
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.message.readBy[bob.user.id]).toBeTruthy();
    expect(ctx.socketSpy.events.some((e) => e.event === 'message:read')).toBe(true);
  });

  it('POST /chat/:chatId/lastseen updates last seen message, prevents backwards regression, and emits socket', async () => {
    const { alice, bob, chatId } = await setupChatWithTwoUsers();

    const m1 = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: 'First' });
    const m2 = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: 'Second' });

    const msg1Id = m1.body.data.message.id as string;
    const msg2Id = m2.body.data.message.id as string;

    const seen2 = await request(ctx.app)
      .post(`/chat/${chatId}/lastseen`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: bob.user.id, messageId: msg2Id });
    expect(seen2.status).toBe(200);
    expect(seen2.body.data.lastSeen.messageId).toBe(msg2Id);
    expect(ctx.socketSpy.events.some((e) => e.event === 'chat:lastseen')).toBe(true);

    const seen1 = await request(ctx.app)
      .post(`/chat/${chatId}/lastseen`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ userId: bob.user.id, messageId: msg1Id });
    expect(seen1.status).toBe(200);
    expect(seen1.body.data.lastSeen.messageId).toBe(msg2Id);
  });

  it('Bonus: PATCH & DELETE /chat/:chatId/message/:messageId enforce sender ownership, block editing deleted messages, and emit sockets', async () => {
    const { alice, bob, chatId } = await setupChatWithTwoUsers();

    const sendRes = await request(ctx.app)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ senderId: alice.user.id, text: 'Original' });
    const messageId = sendRes.body.data.message.id as string;

    const bobEdit = await request(ctx.app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ text: 'Tampered' });
    expect(bobEdit.status).toBe(403);

    const bobDelete = await request(ctx.app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobDelete.status).toBe(403);

    const aliceEdit = await request(ctx.app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'Updated text' });
    expect(aliceEdit.status).toBe(200);
    expect(aliceEdit.body.data.message.isEdited).toBe(true);
    expect(ctx.socketSpy.events.some((e) => e.event === 'message:updated')).toBe(true);

    const aliceDelete = await request(ctx.app)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceDelete.status).toBe(200);
    expect(aliceDelete.body.data.message.isDeleted).toBe(true);
    expect(ctx.socketSpy.events.some((e) => e.event === 'message:deleted')).toBe(true);

    const editDeleted = await request(ctx.app)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'Revive' });
    expect(editDeleted.status).toBe(400);
  });
});
