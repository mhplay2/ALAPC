# QuickDrop Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **PII Isolation (`users/{userId}`)**: A `UserProfile` contains `email`, `displayName`, and `photoURL`. Only the authenticated user with `request.auth.uid == userId` and `email_verified == true` may read, create, or update their own profile. No other user (signed-in or anonymous) can read or list `/users`.
2. **Token Format & Anti-Poisoning (`shares/{shareToken}`)**: Every `shareToken` document ID must strictly match `^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$`. No arbitrary strings or oversized IDs allowed.
3. **Channel Ownership & Instant Revocation**: A `ShareChannel` (`shares/{shareToken}`) is owned by `ownerId == request.auth.uid` (immutable after creation). When a user regenerates their link, the old `ShareChannel` is marked `active: false`. Public `get` and `list` on `/shares/{shareToken}/items` require the parent `ShareChannel` to exist and have `active == true`.
4. **Master Gate on Items (`shares/{shareToken}/items/{itemId}`)**: A `DropItem` can only be created, updated, or deleted if the parent `ShareChannel` exists, has `active == true`, and `ownerId == request.auth.uid`. Unauthenticated users with the exact `shareToken` can only `get` or `list` items on an active channel—never create, update, or delete.
5. **Query Enforcer**: `allow list` on `shares/{shareToken}/items` enforces `resource.data.shareToken == shareToken` and parent channel `active == true`, preventing cross-token scraping and revoked-link access.
6. **Temporal & Structural Integrity**: `createdAt` and `updatedAt` must equal `request.time`. All strings have bounded `.size()` limits, `fileSize` is bounded to `0..104857600`, and no extra/shadow fields are allowed (`hasAll` + `hasOnly`).

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Profile Read**: Unauthenticated `get` on `/users/uid123` -> `PERMISSION_DENIED`.
2. **Cross-User Profile Read (PII Leak)**: User B `get` on `/users/uidA` -> `PERMISSION_DENIED`.
3. **Profile List Scraping**: Signed-in user `list` on `/users` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Profile**: User A creates `/users/uidA` with extra `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Unverified Email Write**: User with `email_verified: false` attempts to create `/shares/abcd-1234-efgh-5678` -> `PERMISSION_DENIED`.
6. **Share Token Spoofing / Hijacking**: User B attempts to create `/shares/abcd-1234-efgh-5678` with `ownerId: "uidA"` -> `PERMISSION_DENIED`.
7. **Owner Mutation Attack**: User A attempts to update `ownerId` or `createdAt` on `/shares/abcd-1234-efgh-5678` -> `PERMISSION_DENIED`.
8. **Malformed Token ID Poisoning**: User A attempts to create `/shares/invalid_token_12345` -> `PERMISSION_DENIED`.
9. **Unauthenticated Item Creation**: Anonymous PC viewer attempts to create `/shares/abcd-1234-efgh-5678/items/item1` -> `PERMISSION_DENIED`.
10. **Unauthenticated Item Deletion**: Anonymous PC viewer attempts to delete `/shares/abcd-1234-efgh-5678/items/item1` -> `PERMISSION_DENIED`.
11. **Revoked Channel Read**: Anonymous PC viewer attempts to list `/shares/revoked-1234-5678-90ab/items` where parent `active == false` -> `PERMISSION_DENIED`.
12. **Client Timestamp Forgery & Oversized Payload**: User A creates `DropItem` with `createdAt` in the past or `content.size() > 50000` or `fileSize > 104857600` -> `PERMISSION_DENIED`.
