# Private vault and recovery

The vault is a prototype browser-encrypted space, separate from account
passwords and wall-display PINs. It needs HTTPS or localhost and an online
connection. Independent cryptographic review, real-phone acceptance and a
more child-friendly recovery flow remain release gates in [ROADMAP.md](ROADMAP.md).

## Using the vault

1. Create a separate vault password of at least 12 characters.
2. Save the one-time recovery key outside the application. The interface
   offers a recovery-file download; keep that file private and out of Git.
3. Enter content and choose **Encrypt & save**. Only the encrypted envelope
   is sent to the server. Private text is not added to offline cache/queues,
   even when trusted shared-data caching is enabled. After a PIN unlock, saving
   also asks for the account password, because a save replaces the whole vault.
   A profile without an account password (a child with only a PIN) can save
   with the PIN, so whoever knows that PIN could overwrite the vault, from any
   device while children may sign in with their PIN. It cannot be read that way.
4. **Lock vault** clears the component's key, plaintext, password and recovery
   fields. Hiding the tab and five minutes of inactivity also trigger locking.
   Unsaved text is cleared. In-flight work is invalidated so a late unlock
   cannot reopen the vault or restore plaintext after locking.

If an unlock is still running, **Cancel unlock** invalidates it. If a save
request was already sent before locking, it may still persist encrypted
content; cancellation does not roll back a server transaction.

To recover a forgotten vault password, choose **Use recovery key**, provide
the saved key and choose a new vault password. Recovery rewraps the existing
data key; it preserves the encrypted content and existing recovery key.
**Changing the vault password does not revoke the recovery key.** Recovery-key
rotation is not implemented. Losing both password and recovery key is
unrecoverable; resetting an account password cannot unlock the vault.

## Storage format and limits

Format 1 uses a random 256-bit data key, AES-256-GCM with fresh 96-bit IVs,
and application-format additional authenticated data. PBKDF2-SHA-256 with
600,000 iterations derives the password wrapping key from a random salt.
A separate random 256-bit recovery key wraps another copy of the data key.
Imported data keys are non-extractable Web Crypto keys. The server stores
the envelope and a revision number, not the user's vault password or recovery key.

The API rejects stale revision saves rather than overwriting another device.
After a conflict, reload the encrypted vault before retrying; unsaved text
exists only in the current component and is lost on lock or reload.

These protections concern stored data. A server operator who can change the
JavaScript delivered to the browser can capture secrets. Format 1 is not bound
to an owner's identity or database revision and does not prevent a database
operator from swapping or rolling back envelopes. A reviewed format migration
is planned. Clearing React state also cannot guarantee secure erasure of
JavaScript strings or protection against a compromised browser/device.

## Verification

Run `pnpm test:vault` on Node.js 24. Automated checks cover encryption and
recovery round trips, wrong passwords/recovery keys, deterministic ciphertext
and IV tampering, password policy, non-extractable keys, fresh IVs and large
content. Passing tests are not an independent security audit.

Browser checks with a disposable household exercised creation, encrypted
saving, recovery with a replacement password, manual locking and a simulated
tab-hide event. Delaying Web Crypto confirmed that cancelling an unlock kept
the vault locked and locking during encryption prevented the pending save
request. Trusted shared-data caching was enabled during a check that neither
vault plaintext nor the recovery key entered localStorage. Real five-minute
idle timing, mobile HTTPS and multi-device conflict UX still need acceptance
review; the general app-shell integration is tracked separately.
