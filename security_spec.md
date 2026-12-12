# Security Specification & Data Invariants

## 1. Data Invariants
1. **Owner-Only Profile Isolation**: A `/users/{userId}` document may only be created, read, or updated by the authenticated, email-verified user whose `request.auth.uid` equals `userId`. Collection-wide listing of `/users` is denied (`allow list: if false`) to protect PII (`email`).
2. **Master Gate on Subcollections**: A `/users/{userId}/takes/{takeId}` document cannot be created or modified unless the parent `/users/{userId}` document exists (`exists(...)`) and belongs to `request.auth.uid`.
3. **Immutable Identity & Timestamps**: `uid`, `ownerUid`, `id`, and `createdAt` cannot be altered after creation. `createdAt` and `updatedAt` / `lastLoginAt` must equal `request.time`.
4. **Strict Field Allowlisting & Size Bounds**: Every write validates exact required and allowed keys (`hasAll` + `hasOnly`), string lengths matching `firebase-blueprint.json` (`script <= 6000`, `srtText <= 24000`), and strict enum constraints (`language`, `tonePreset`, `voiceMode`).

## 2. The "Dirty Dozen" Attack Payloads (All Expected: PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: Read `/users/uid123` with `request.auth == null`.
2. **Unverified Email Spoofing**: Write `/users/uid123` with `email_verified: false`.
3. **Cross-User PII Read**: Read `/users/victimUid` while authenticated as `attackerUid`.
4. **Users Collection Scrape**: `list` query on `/users` while signed in.
5. **UID Spoofing on Create**: Create `/users/attackerUid` with `{ uid: "victimUid", ... }`.
6. **Ghost Field / Privilege Escalation**: Create `/users/attackerUid` with extra field `isAdmin: true` or `role: "admin"`.
7. **Timestamp Backdating**: Create `/users/attackerUid` with client-forged `createdAt` != `request.time`.
8. **ID Poisoning**: Create `/users/attackerUid/takes/../../bad` or a 300-char ID failing `isValidId`.
9. **Orphaned Subcollection Write**: Create `/users/attackerUid/takes/t1` before `/users/attackerUid` exists.
10. **Cross-Tenant Take Listing**: `list` `/users/victimUid/takes` as `attackerUid`.
11. **Payload Exhaustion ("Denial of Wallet")**: Create `/users/attackerUid/takes/t1` with a 50,000-char `script`.
12. **Immutable Field Mutation**: Update `/users/attackerUid/takes/t1` attempting to mutate `ownerUid` or `createdAt`.
