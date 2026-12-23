# Real-Time Chat Backend (`codes-for-tom-project`)

A strictly typed TypeScript backend for 1:1 and group chat built with **Express**, **PostgreSQL (Sequelize ORM)**, **Firebase Firestore**, **Socket.IO**, and **Zod**, following **OOP + SOLID** design principles with explicit transaction `commit`/`rollback` handling.

## Architecture Overview

- **PostgreSQL (Sequelize ORM):** Stores relational data (`users`, `user_sessions`, `chats`, `chat_members`) with UUID primary keys, foreign key constraints, and a canonical unique `direct_key` for race-safe 1:1 chat deduplication.
- **Firebase Firestore:** Stores chat messages, per-message read receipts (`readBy`), and per-user `lastSeen` tracking under `${FIRESTORE_COLLECTION_PREFIX}_chats/{chatId}/messages/{messageId}`.
- **Socket.IO:** Authenticated WebSocket server (strict JWT + active session check) that auto-subscribes connected users to their chat rooms and broadcasts real-time events (`chat:created`, `message:new`, `message:updated`, `message:deleted`, `message:read`, `chat:lastseen`, `chat:members_added`, `chat:member_removed`, `typing:start`, `typing:stop`).
- **Authentication:** Strict JWT middleware on all protected routes (no optional auth middleware). `POST /auth/logout` revokes the session (`jti`) in PostgreSQL and disconnects active sockets for that session.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (see `.env.example`):
   - Set PostgreSQL credentials (`DB_NAME=codes-for-tom-project`, `DB_USER`, `DB_PASSWORD`, etc.)
   - Ensure the PostgreSQL database `codes-for-tom-project` exists.
   - Set `JWT_SECRET` and Firebase Admin SDK credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIRESTORE_COLLECTION_PREFIX`).
3. Run PostgreSQL migrations:
   ```bash
   npm run db:migrate
   ```
4. Start the server:
   ```bash
   npm run dev
   ```
5. Type-check & run automated tests:
   ```bash
   npm run typecheck
   npm test
   ```

## API Endpoints

### Authentication & Users
- `POST /auth/signup` — Register user (`{ name, email, password }`), returns `{ user, token }`
- `POST /auth/login` — Authenticate (`{ email, password }`), returns `{ user, token }`
- `POST /auth/logout` *(Auth required)* — Revokes current session & disconnects sockets
- `GET /auth/me` *(Auth required)* — Returns authenticated user profile
- `GET /user` *(Auth required)* — Lists other users

### Core Chat & Messaging *(Auth required on all routes)*
1. `POST /chat/create` — Body: `{ userAId, userBId }` → returns `{ chatId, data: { chat, created } }`
2. `POST /chat/:chatId/message/send` — Body: `{ senderId, text }` → stores in Firestore & emits `message:new`
3. `GET /chat/:chatId/messages?limit=50&cursor=<messageId>` — Returns messages ordered chronologically
4. `POST /chat/:chatId/message/:messageId/read` — Body: `{ userId }` → updates Firestore `readBy` & emits `message:read`
5. `POST /chat/:chatId/lastseen` — Body: `{ userId, messageId }` → updates Firestore `lastSeen` & emits `chat:lastseen`
6. `GET /user/:userId/chats` — Lists user's chats with member IDs from PostgreSQL

### Bonus Endpoints *(Auth required on all routes)*
- `POST /chat/group` — Body: `{ name, memberIds }` → creates group chat
- `POST /chat/:chatId/members` — Body: `{ memberIds }` → adds members (admin only)
- `DELETE /chat/:chatId/members/:memberId` — Removes member (admin) or leaves group (self)
- `PATCH /chat/:chatId/message/:messageId` — Body: `{ text }` → edits own message & emits `message:updated`
- `DELETE /chat/:chatId/message/:messageId` — Soft-deletes own message & emits `message:deleted`

## Postman Collection

Import both files from `postman/`:
- `postman/codes-for-tom-project.postman_collection.json`
- `postman/codes-for-tom-project.postman_environment.json`

The collection includes pre-configured dummy payloads and test scripts that automatically save `token`, `userAId`, `userBId`, `chatId`, `groupChatId`, and `messageId` between requests.

## CI/CD Pipeline

The GitHub Actions workflow in `.github/workflows/ci-cd.yml` runs `npm ci`, `npm run typecheck`, `npm run build`, and `npm test` on pushes/PRs to `main`, and automatically deploys over SSH on pushes to `main`.

Required GitHub repository secrets for auto-deployment:
- `DEPLOY_HOST` — target server IP or hostname
- `DEPLOY_USER` — SSH username
- `DEPLOY_SSH_KEY` — private SSH key
- `DEPLOY_PORT` — SSH port (defaults to `22`)
- `DEPLOY_PATH` — absolute path to the cloned repo on the server (with `.env` already configured there)

## Socket.IO Events

Connect with:
```ts
const socket = io('http://localhost:3000', {
  auth: { token: 'YOUR_JWT_TOKEN' },
});
```
- **Server → Client:** `socket:ready`, `chat:created`, `chat:updated`, `chat:members_added`, `chat:member_removed`, `message:new`, `message:updated`, `message:deleted`, `message:read`, `chat:lastseen`, `typing:start`, `typing:stop`
- **Client → Server:** `chat:join` (`{ chatId }`), `chat:leave` (`{ chatId }`), `typing:start` (`{ chatId }`), `typing:stop` (`{ chatId }`)
