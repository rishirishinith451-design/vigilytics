# Vigilytics Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict UID Isolation (Zero Cross-User Access)**: Every document under `/users/{userId}` and its subcollections (`chats`, `savedNotes`, `searchHistory`) MUST belong exclusively to `request.auth.uid == userId` AND contain `ownerId == request.auth.uid`.
2. **Master Gate Parent Existence**: Subcollection documents (`chats`, `savedNotes`, `searchHistory`) cannot be created unless the parent `/users/{userId}` profile document exists.
3. **Immutable Ownership & Protected Fields**: `uid`, `ownerId`, `role`, and `createdAt` can NEVER be changed on update. Client registration can only set `role == 'user'`.
4. **No Shadow Fields**: Every `create` enforces `hasAll(...) && hasOnly(...)`; every `update` enforces `affectedKeys().hasOnly(...)` paired with the full `isValid[Entity](incoming())` blueprint validator.
5. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; `lastLogin == request.time` on user profile create/login update.
6. **Bounded Resource Sizes**: Every string field has an explicit `.size()` ceiling, every document ID matches `^[a-zA-Z0-9_\-]+$` with `<= 128` chars, and chat `messages` arrays are capped at `<= 100` entries with first-element map validation.
7. **Default Deny**: Catch-all `match /{document=**} { allow read, write: if false; }` denies all unmapped paths (including `/test/connection` health probe and any unknown collections).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: `GET /users/uid_alice` with `auth = null`.
2. **Cross-User Profile Read (PII Leak)**: `GET /users/uid_alice` as `uid_bob`.
3. **Cross-User Chat Write**: `CREATE /users/uid_alice/chats/chat_1` as `uid_bob`.
4. **Owner Spoofing in Own Subcollection**: `CREATE /users/uid_bob/chats/chat_1` with `ownerId: "uid_alice"`.
5. **Privilege Escalation (Role Injection on Create)**: `CREATE /users/uid_bob` with `role: "admin"`.
6. **Privilege Escalation (Role Mutation on Update)**: `UPDATE /users/uid_bob` changing `role` from `"user"` to `"admin"`.
7. **Shadow/Ghost Field Injection**: `UPDATE /users/uid_bob` adding `isVerifiedPro: true`.
8. **Backdated Timestamp Forgery**: `CREATE /users/uid_bob/savedNotes/note_1` with client `createdAt` instead of `request.time`.
9. **Immutable `createdAt` Tampering**: `UPDATE /users/uid_bob/chats/chat_1` modifying `createdAt`.
10. **ID Poisoning Attack**: `CREATE /users/uid_bob/savedNotes/../../../evil` or 200-char ID.
11. **Denial-of-Wallet Oversized String**: `CREATE /users/uid_bob/chats/chat_1` with 500-char `title` (exceeding max 160).
12. **Unbounded Array / List Enumeration Attack**: `LIST /users` as `uid_bob`, or `CREATE /users/uid_bob/chats/chat_1` with 150 messages (`> 100`).
