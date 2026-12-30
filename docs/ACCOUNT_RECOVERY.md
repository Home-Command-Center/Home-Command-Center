# Account recovery

What to do when someone forgets their account password. The app sends no email,
so none of this needs a mail server. If a child forgot a PIN, an adult sets a new
one instead.

| Way                | Who can use it                       | What you need                               |
| ------------------ | ------------------------------------ | ------------------------------------------- |
| **Recovery code**  | Anyone with an account               | A code saved earlier                        |
| **Reset link**     | Anyone, with help from an admin      | An admin who confirms their own password    |
| **Server command** | Whoever runs the server; last resort | Access to the server ([how](OPERATIONS.md)) |

## Recovery code

Make one in Preferences and print or save it: it is shown only once. The first
admin is offered one at the end of setup. It does not expire and works once. Making
a new one cancels the old one.

To use it, choose "Forgot password?" on the sign-in page and enter your email, the
code and a new password.

## Reset link

An admin opens Household, chooses the person and confirms their own password. The
link is shown once, to hand over in person. It works once, for one hour, and a newer
link cancels an older one.

**Know the risk:** an admin could use the link themselves, sign in as that person and
read their private notes, lists and habits. The app cannot prevent this, but it makes
it visible:

- The person sees who made the link and when, at their next sign-in.
- While a link is open, they can see and cancel it where they are signed in.
- Preferences keeps a history that nobody can remove.

## After any reset

- The person is signed out everywhere, including wall screens they registered.
- Open reset links for them are cancelled.
- **The private space stays locked.** It has its own password and recovery key, and
  no account reset can open it.

Codes and links are stored only as hashes, and repeated wrong attempts are limited.
