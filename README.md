General Information:
--------------------

This is a PHP Chat based on LE CHAT v.1.14. An up-to-date copy of this script can be downloaded at https://github.com/DanWin/le-chat-php
The original perl LE CHAT script by Lucky Eddie can be downloaded at [this github fork](https://github.com/virtualghetto/lechat).
If you add your own cool features or have a feature request, please tell me and I will add them, if I like them.
Please also let me know about any bugs you find in the code, so I can fix them.
Now a piece of information about the origin of the name "LE CHAT" copied from the original script:
The "LE" in the name you can take as  "Lucky Eddie", or since the script was meant to be lean and easy on server resources, as "Light Edition".
It may even be the French word for "the" if you prefer. Translated from French to English, "le chat" means: "the cat".

Features:
---------

* Optimized for Tor
* No JavaScript required; optional JavaScript message refresh can be enabled in Setup and is disabled by default
* Optional browser-to-browser encryption for private messages when JavaScript refresh and Web Crypto are available; plaintext fallback remains available
* Cookies supported, but not needed
* CAPTCHA
* Multiple languages (20+ languages)
* Members and guests
* Waiting room for guests
* Moderatoral approval of new guests
* Public, member, moderator and admin only chats
* Admin-created chatrooms with built-in-role and custom-role access restrictions
* Custom permission roles alongside the built-in roles
* Private messages
* Message editing, encrypted @mention notices, and message search
* Staff-pinned messages and private per-user bookmarks
* Private group chats and expiring rooms with encrypted metadata; group memberships are encrypted
* Multi-line messages
* Change font, colour and refresh rate in profile settings
* Autologout when inactive for some time
* Image embedding
* Notes for admins and moderators
* Message reporting, a staff review inbox and an auditable staff log
* PGP-authenticated self-service password resets for accounts with a PGP key configured
* Passwordless PGP login, no-script emoji reactions and clickable reply links
* Optional encrypted email addresses for verification, passwordless login, password reset and email 2FA
* Message numbers shown before each message for easy reference
* Admin, staff, public and personal notes encrypted in the database
* Clone the chat to have multiple tabs
* Kick chatters
* Clean selected messages
* Clean the whole room
* Plain text message filter
* Regex message filter
* 2FA via PGP
* And more

Administration:
----------------

After upgrading, visit the Setup page once to apply the database updates. Admins can create custom roles and assign them to members; custom permissions supplement the existing built-in roles. Staff with room-management permission can create rooms restricted by built-in role and, optionally, a custom role. Members can report messages for review in the staff inbox. PGP login and password recovery require a PGP public key; email login and password reset require a verified email address.

Admins can select built-in seasonal themes or define custom named global themes in Setup, each with its own background colour, font colour, and CSS. The default option continues to use the existing global colour and CSS settings.

The database update encrypts PGP public keys and replaces stored nicknames and account-name references with keyed lookup tokens. The encrypted identity mapping preserves names for the application; equality and case-insensitive lookup patterns remain visible to the database. Keep `ENCRYPTKEY_PASS` unchanged and backed up or the encrypted names and PGP keys cannot be recovered. The migration is automatic when visiting Setup; back up the database first.

Staff with moderation access can kick reported users from the staff inbox; this applies the configured kick penalty. Staff-log entries, including usernames and deleted-message contents, are encrypted at rest with the database encryption key and decrypted for authorized viewers. Existing log entries are encrypted when you visit the Setup page after upgrading. Because the log can contain private message content, grant staff-log access only to trusted staff and keep `ENCRYPTKEY_PASS` backed up securely.

Admins and members with the `Manage bots` permission can use `bots.php` to create bots, revoke tokens, and rotate tokens. The token is shown only once after creation or rotation. Bot names and token values are encrypted in the bot registry; bot message history stores an opaque bot ID and resolves its display name from the encrypted registry when messages are read. Bots authenticate each request with `Authorization: Bearer <token>`. See `api/index.php` for the JSON API guide. Bots can read and post only in rooms open to guests; room reads are limited to once every 10 seconds, and sends to five messages per rolling 10 seconds. Use HTTPS and do not put tokens in URLs.

Account passwords use PHP's Argon2id password API with 1,000 KiB memory cost, 20 iterations, and 10 threads. PHP generates and stores a unique random salt in each password hash; older hashes are upgraded on successful login. The encoded hash length is set by PHP.

Members can optionally add an email address in their profile. The address must be verified before it can be used for email login, password reset, or email two-factor authentication, and it is encrypted before it is stored in the database. Configure SMTP and database credentials in the configuration section at the bottom of `chat.php`. Use TLS or SSL for SMTP and protect the script because it contains credentials. When both PGP and email are configured for two-factor authentication, PGP is used for password logins; passwordless login and password reset let the member choose either configured method. New backup exports are encrypted with `ENCRYPTKEY_PASS`; older plaintext JSON backups remain importable. Protect backup exports and retain the same encryption key for restoration.

Database note encryption, staff-log encryption, and optional public-message encryption require `libsodium`. Private messages, group-chat messages, and sensitive feature metadata remain encrypted even when public-message encryption is disabled. New encrypted data uses XChaCha20-Poly1305 with a fresh random nonce per value; the updater migrates legacy AES-GCM data while retaining read compatibility for old ciphertext. Set `ENCRYPTKEY_PASS` to a unique, high-entropy secret before relying on database encryption, and preserve that secret in a secure backup. Encryption protects database contents at rest, not data from a compromised application server.

When JavaScript message refresh is enabled, browsers with Web Crypto support generate a session-scoped RSA-OAEP key pair and publish the public key for private-message encryption. Message text is encrypted with a fresh AES-256-GCM key, wrapped separately for sender and recipient; encrypted messages display a lock after decryption. Private keys remain in the browser tab's session storage, so closing the tab or losing that storage makes those messages undecryptable. JavaScript-disabled browsers retain the plaintext workflow. This protects message content in transit and storage, but does not protect against a compromised server serving malicious JavaScript.

Uploaded files use a separate `FILE_ENCRYPTKEY_PASS` secret. Set it to a unique, high-entropy value and keep it backed up; changing it makes existing uploads unreadable. Files use authenticated AES-256-GCM when OpenSSL supports it, otherwise XChaCha20-Poly1305 through libsodium. Per-file keys are derived with PBKDF2-HMAC-SHA-256 and a random salt, and each chunk is authenticated against its sequence position and total chunk count. The Setup-page database upgrade migrates existing secretstream-encrypted uploads; back up the database and preserve both encryption passwords before upgrading.

The identity-aware database statements require non-persistent PDO connections, so the `PERSISTENT` setting is disabled for these connections.

Super-Admins can configure the Dead Man's Switch at `admin/dms/checkin.php`. Initial setup requires the one-time Argon2id bootstrap password in `admin/auth.php`, then sets a distinct check-in password, a separate DMS encryption password, a check-in interval (one hour by default), and complete PHP source to replace `chat.php` if a check-in is missed. The optional database-table destruction action is off by default. After setup, `admin/auth.php` is no longer used for DMS authentication; use the configured check-in password. DMS settings and the check-in password hash are encrypted with the separate DMS password, which is itself encrypted in the database using `ENCRYPTKEY_PASS`. A database-only leak does not reveal these settings, but a compromised application server can access the wrapping key.

Run `php cron/dms-check.php` from the command line on a schedule (once per minute is recommended). The checker is CLI-only, serializes concurrent runs, logs missed deadlines to the PHP/server error log, replaces `chat.php` once, and exits on later runs using a local trigger marker. Serve the check-in page over HTTPS and ensure the account running the checker can write to `chat.php` and the `cron` directory. Back up `chat.php` and the database before enabling the switch; database destruction is irreversible, and a replacement file must be valid PHP. After restoring the application manually, visit the DMS page to reconfigure or re-arm it.

To configure the application, edit the database, encryption, and SMTP constants in the configuration section at the bottom of `chat.php`. `SMTP_PORT` defaults to `587`, and `SMTP_SECURITY` accepts `tls`, `ssl`, or `none`. Set unique encryption keys for a new installation. When upgrading an existing deployment, retain its current `ENCRYPTKEY_PASS`, `FILE_ENCRYPTKEY_PASS`, and `AES_IV_PASS` values so encrypted data remains readable.

Messages support safe inline BBCode (`[b]`, `[i]`, `[u]`, `[s]`, `[quote]`, `[code]`, and `[url]`) and common Markdown emphasis, links, headings, quotes, lists, and code. Open a separate JavaScript-free PM window at `chat.php?window=pm` while logged in.

Releases:
---------

Pushing a version tag matching `v*` creates a published GitHub release with automatically generated release notes. GitHub provides source code zip and tar.gz archives for the release.

Installation Instructions:
--------------------------

You'll need to have php with `gettext`, `pdo`, `pcre`, `mbstring`, `date` and `sodium` extensions, and a web-server installed. The `sodium` extension is required for encrypted staff logs, bot names, bot tokens, and DMS settings.
You will also need the `pdo_sqlite`, `pdo_mysql` or `pdo_pgsql` extension, depending on which database you choose.
Optionally, you can install:
- the `gd` extension for the captcha feature
- the `json` extension for save/restore
- the `intl` extension for browser language detection
- APCu, Memcached, or Redis caching to lessen database load. Set `CACHE_BACKEND` in the script configuration to `apcu` (requires the APCu extension), `memcached` (requires the Memcached extension and server), `redis` (requires the PHP Redis extension and a Redis server), or `none` to disable caching.
- a MySQL or PostgreSQL server to use as an external database instead of SQLite
When you have everything installed and use MySQL or PostgreSQL, you'll have to create a database and a user for the chat.
Edit the database credentials and encryption secrets in the configuration section at the bottom of the script. Protect the script file because it contains these settings.
Then copy the script to your web-server directory and call the script in your browser with a parameter like this:
	http://(server)/(script-name).php?action=setup
Now you can create the Superadmin account. With this account you can administer the chat and add new members and set the guest access.
As soon as you are done with the setup, all necessary database tables will be created and the chat can be used.
Note: If you updated the script, please visit http://(server)/(script-name).php?action=setup again, to make sure, that any database changes are applied and no errors occur.

Upgrading:
----------
* As a precaution, backup your database before upgrading.
* Edit the config inside `chat.php` to match your existing config
* Upload all files to your server.
* Open `chat.php` in the browser to apply database migrations.

Translating:
------------

Translations are managed in [Weblate](https://weblate.danwin1210.de/projects/DanWin/le-chat-php).
If you prefer manually submitting translations, the script `update-translations.sh` can be used to update the language template and translation files from source.
It will generate the file `locale/le-chat-php.pot` which you can then use as basis to create a new language file in `YOUR_LANG_CODE/LC_MESSAGES/le-chat-php.po` and edit it with a translation program, such as [Poedit](https://poedit.net/).
Once you are done, you can open a pull request, or [email me](mailto:daniel@danwin1210.de), to include the translation.

Regex:
------

Yes, the chat supports regular expression filtering of messages. As regex tends to be difficult for most people, I decided to give it an extra section here.
Regex is very powerful and can be used to filter messages that contain certain expressions and replace them with something else.
It can be used e.g. to turn BBCode into HTML, so it is possible to use BBCode in the chat to format messages.
To do this, use this Regex-Match `\[(u|b)\](.*?)\[\/\1\]` and this Regex-Replace `<$1>$2</$1>` and your text will be `[b]bold[/b]` or `[u]underlined[/u]`.
You can also use smilies by using this Regex-Match `(?-i::(cry|eek|lol|sad|smile|surprised|wink):)` and this Regex-Replace `<img src="/pictures/$1.gif" alt=":$1:">`
And now if you enter `:smile:` an image with the smiley will be loaded from your server at `/pictures/smile.gif`.
The following should be escaped by putting `\` in front of it, if you are trying to match one of these characters `/ \ ^ . $ | ( ) [ ] * + ? { } ,`.
I used `/` as delimiter, so you will have to escape that, too. The only options I used is `i` to make the regex case insensitive.
If you want to test your regex, before applying you can use [this site](http://www.phpliveregex.com/) and enter your Regex and Replacement there and click on preg_replace.
If you never used regex before, check out [this starting guide](http://docs.activestate.com/komodo/4.4/regex-intro.html) to begin with regular expressions.

See it in action:
-----------------
There are multiple chats on Tor using this chat script in production, where you can jump right in and test this script yourself. You will need to use TorBrowser or anoter tor-enabled browser to open these links:

- [Black Hat Chat](http://blkhatjxlrvc5aevqzz5t6kxldayog6jlx5h7glnu44euzongl4fh5ad.onion/)
- [Abyss Cyber Chat](http://y435nn4wtk4ots4bj3m7fr3ey4tvwjeqnw4o2csvbnt4ayilrwdo77yd.onion/)

- [Red Hat Chat](http://3bu5sy446zbvqugbomvulx4ev43s2tgqcilvsg5oqlvguuziutljzgad.onion/)
- [可愛い](http://kawaiientmjfx4hjvwyjl2owa3pvrncsaotbws2ichnhh76uxd3yhbyd.onion)
