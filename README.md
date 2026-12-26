# Kindred: friendship and interest community

Full-stack demo: React + Vite client, Node + Express + Socket.IO server, JSON file storage.

## Run (Node 20.19+ or 22.12+)

```bash
npm install
npm run dev
```

`npm run dev` starts the API/socket server on http://localhost:3001 (auto-restarting on server changes) and the Vite client on http://localhost:5173. Open the client link. The server creates `server/data.json` and seeds it on first start.

Production build:

```bash
npm run build
npm start   # serves dist/ and the API on http://localhost:3001
```

| Role  | Email               | Password   |
|-------|---------------------|------------|
| Admin | ihirweganzo@gmail.com | ihirwe123 |
| User  | alice@kindred.test  | User123!   |
| User  | bob@kindred.test    | User123!   |

**Try the chat:** open two browser windows (or browsers), log in as Alice in one and Bob in the other. Messages arrive in real time through Socket.IO. The client reconnects automatically and re-syncs missed messages.

## Structure

- `server/index.js` Express API + Socket.IO, auth, chat, admin, plans, rate limits, security headers, graceful shutdown.
- `server/db.js` atomic JSON storage, validation/normalization, seeding, async scrypt password hashing, expiring sessions.
- `src/store.js` API client (timeouts, session expiry handling), session token per tab (`sessionStorage`), resilient socket hook.
- `src/App.jsx` navigation, roles, plans, connection status.
- `src/Auth.jsx` sign up and login.
- `src/Social.jsx` discovery and chat.
- `src/Admin.jsx` dashboard with search/filter and member actions.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Service health and uptime |
| POST | `/api/auth/register` | Create account, returns `{ token, me }` |
| POST | `/api/auth/login` | Log in, returns `{ token, me }` |
| POST | `/api/auth/logout` | Revoke token and disconnect that session's sockets |
| GET | `/api/state` | Users and messages visible to the caller |
| POST | `/api/messages` | Send message `{ to, text }` (plan limits enforced) |
| PATCH | `/api/me/plan` | Switch plan `{ plan }` (demo checkout) |
| PATCH | `/api/users/:id` | Admin: change `plan` / `banned` |
| DELETE | `/api/users/:id` | Admin: delete member and their messages |

Socket events: `message` (new message) and `refresh` (users/plans/roles changed). Auth via `auth.token` in the handshake. Sessions expire after 7 days.

## Limits and operations

- Roles, passwords, daily message limits and admin actions are enforced on the server. Daily quotas use UTC days so client and server agree.
- Auth attempts and message sending are rate limited; JSON bodies are size limited; responses are compressed and include security headers.
- Sockets are disconnected immediately when a token is revoked, an account is suspended, or a member is deleted.
- Storage is a JSON file with atomic writes, suitable for a demo; payments are simulated. For real use, swap `server/db.js` for a database and add a payment provider.
