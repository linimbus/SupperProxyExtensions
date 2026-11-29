# SupperProxy

English | [简体中文](README_zh.md)

A proxy switcher for Chrome / Edge (Manifest V3) with four working modes: **Direct / System proxy / Proxy mode / Rules mode**. You can save multiple upstream profiles and switch between them at any time.

![Settings page](docs/options.png)

![Rule set page](docs/rule-set.png)

![Popup](docs/popup.png)

## Features

- **Four working modes**
  - Direct: all traffic bypasses proxies
  - System proxy: follow the operating system proxy settings
  - Proxy mode: use the selected proxy profile
  - Rules mode: route traffic through rule sets; unmatched traffic uses your chosen target (Direct or a proxy profile)
- **Multiple proxy profiles**: add, edit, delete and activate independently
- **Upstream protocols**: HTTP, HTTPS (TLS to proxy), SOCKS5
- **Proxy authentication**: optional username / password, automatically answers 407 challenges
- **No Proxy list**: local addresses and common private networks included by default; edit by line, comma or semicolon
  - `<local>`, `localhost`, `127.0.0.1`, `[::1]`
  - `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `192.168.*.*`
  - Supports wildcards such as `*.example.com` and CIDR notation
- **Upstream TLS version (recorded)**: minimum TLS 1.2 / 1.3; requires a local proxy helper to take effect (see limitations below)
- **Domain rule sets**: group domains into named sets; each set can be enabled or disabled independently and bound to Direct or a proxy profile. Domains are maintained on a dedicated page and support import / export
- **Profile import / export**: JSON backup and migration; invalid or duplicate profiles are skipped automatically
- **Backup and restore**: export / import all settings, including proxy profiles, working mode, rule sets and the unmatched-rule target
- **Multilingual UI**: English / Deutsch / Français / 日本語 / 한국어 / 简体中文 / 繁體中文 / Русский; follows the browser language by default and can be overridden
- **Popup shortcuts**: switch modes and profiles, check status, open settings
- **Status feedback**: the toolbar badge shows the current mode; warnings appear when another extension or policy takes over proxy settings

## Installation

1. Open `chrome://extensions` or `edge://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select this directory
4. Pin the extension to the toolbar

Requires Chromium **108+** (`webRequestAuthProvider` is available from 108).

## Interface language

Supported languages:

- English
- Deutsch
- Français
- 日本語
- 한국어
- 简体中文
- 繁體中文
- Русский

The extension follows the browser language by default (`chrome.i18n.getUILanguage()`). You can also choose a language specifically for the extension in the **Language** card at the top of the settings page. The settings page, popup and rule set page update immediately after switching.

The extension name and description shown in the browser's extension manager come from `_locales` and follow the browser UI language. The extension's own UI uses the language selected above.

## Usage

1. Click the toolbar icon to open the popup, or open **Manage settings** from the popup
2. Choose a working mode (Direct / System proxy / Proxy mode / Rules mode)
3. In Proxy mode or Rules mode, click **New profile** and fill in:
   - Profile name
   - Upstream protocol (HTTP / HTTPS / SOCKS5)
   - Server address and port
   - Username / password (leave empty if authentication is not required)
   - No Proxy addresses
4. Save and click the profile card to use it; you can also use it as the Rules mode unmatched target
5. In Rules mode, create a set under **Domain rules**, then click **Manage domains** to maintain domains, target and import / export on its dedicated page

### Profile import / export

The profile list provides **Import** and **Export** buttons:

- **Export**: creates `supperproxy-profiles-<time>.json` with all proxy profiles.
- **Import**: accepts the exported format, a profile array, or `{ "profiles": [...] }`.
  - Imported profiles always receive new internal IDs and do not overwrite existing ones
  - Invalid entries, missing address/port, or exact duplicates are skipped
  - Imported profiles are appended to the current list
- Example: `examples/profiles.example.json`

> Exported files contain proxy usernames and passwords in plain text. Keep them safe and never upload them publicly.

### Domain rule sets

Rule sets are used only in **Rules mode**. **Proxy mode** sends all traffic to the selected proxy profile and does not apply rule sets.

Rules mode also has a global **When no rule matches** option. When no set matches, traffic goes to:

- **Direct**
- **Proxy 1 / Proxy 2 / …** (a specific proxy profile)

> System proxy cannot be used as a set target or an unmatched target because PAC cannot switch to the system proxy by domain. To use the system proxy, switch the working mode to System proxy.

Rule sets are managed as groups. Each set has an independent enabled state. The main settings page handles creating, renaming, enabling / disabling, deleting and bulk import / export of sets. Domains are maintained on a dedicated page for each set.

**Main settings page**

- Choose Direct or a proxy profile under **When no rule matches**
- Click **New set** to create a set and enter a name
- Each set card shows its domain count, target and enabled state
- The toggle on each card controls whether that set participates in Rules mode
- **Rename** and **Delete** affect only the selected set
- Click **Manage domains** to open the set's dedicated page
- **Import sets / Export sets** back up all sets at once

**Set page**

- Change the set's target: Direct or a proxy profile
- Add domains and edit or delete them individually
- Search / filter domains
- Import / export the set's domains and target
- If the set is disabled on the main page, the set page shows a notice but remains editable

A domain can belong to only one set. Duplicates are rejected with a message when adding or importing.

Rule matching semantics:

| Pattern | Matches |
| --- | --- |
| `domain.com` | `domain.com` and all subdomains |
| `*.google.com` | `google.com` and all subdomains |
| `*.google.*` | `google.com`, `www.google.co.uk`, etc. |
| `ads*.example.com` | Domains starting with `ads` and ending with `.example.com` |

- When multiple rules match, **the more specific rule wins** (more non-wildcard characters). For example, `mail.google.com` beats `*.google.com`, and `*.google.com` beats `*.google.*`
- Unmatched domains use the target selected under **When no rule matches**
- Each profile's own No Proxy list still applies
- Rule domains must use ASCII; convert IDN domains to Punycode first

**Single set export / import:**

- On a set page, click **Export** to create `supperproxy-ruleset-<set-name>-<time>.json` with the set name, enabled state, target and domains
- Click **Import**:
  - A set JSON file replaces the current set's domains, target and enabled state
  - A string array appends domains to the current set
  - Files containing multiple sets are also supported: a set with the same name is preferred; a single-set file is imported directly
- Invalid and duplicate domains are skipped (duplicates are also checked across sets)
- If the target proxy profile is not available on this machine, the current target is kept and a notice is shown

  ```json
  ["domain.com", "*.xxx.com", "*.google.*"]
  ```

- Examples: `examples/rule-set.example.json` (single set), `examples/rule-sets.example.json` (multiple sets), `examples/rules.example.json` (domain array)

**Export / import all sets:**

- **Export sets** on the main settings page creates `supperproxy-rulesets-<time>.json` with the name, enabled state, target and domains of every set
- **Import sets** accepts that file or any JSON containing `ruleSets`:
  - Merge by set name: sets with the same name have their domains, target and enabled state replaced; other sets are kept
  - New sets are appended
  - Invalid and duplicate domains are skipped (duplicates are also checked across sets)
  - If a target proxy profile is not found, the set is bound to the current profile or changed to Direct with a notice

### Full configuration backup

The **Backup and restore** card at the bottom of the settings page can export / import the entire extension configuration:

- **Export all settings**: creates `supperproxy-backup-<time>.json`
  - Proxy profiles (including username, password, No Proxy and recorded TLS fields)
  - Current working mode and current proxy profile
  - All rule sets (enabled state, target and domains)
  - Rules mode unmatched target
- **Import all settings**: overwrites all current settings and asks for confirmation first
- Backup files contain plain-text passwords. Store and transfer them only on trusted devices

> When domain rules are enabled, the extension generates a PAC script locally to route by domain. The PAC script is never uploaded to any server.

> Upgrading from 1.1.x / 1.2.x migrates old "domain → profile" rules into sets automatically: each profile becomes a set named "<profile name> rules", and bindings are preserved. If the old mode was Proxy mode with rules enabled, the extension switches to Rules mode to keep the rules working. In 1.4, the unmatched target defaults to the profile active at the time. Since 1.5 the global "Enable rules" switch is gone: if global rules were disabled before upgrading, all sets are migrated as disabled and can be enabled individually on the main page.

## About the TLS option (important)

The `chrome.proxy` extension API **only supports specifying proxy protocol, host, port and bypassList**. It cannot set the TLS version used to connect to an upstream HTTPS proxy.

Therefore, the **Minimum TLS version** setting is **saved with the profile** but **does not change browser behavior** when the extension is used alone. If you must force TLS 1.2/1.3, you need a local proxy helper (a native program) that terminates TLS, and point the browser proxy at that helper. This component is outside the extension.

The extension also cannot disable Chrome's validation of upstream proxy certificates. If an upstream HTTPS proxy uses a self-signed certificate, use HTTP instead or trust the certificate in the system store. Browser-level certificate errors (errors when visiting websites) are also outside this extension's control.

### ERR_PROXY_CERTIFICATE_INVALID

This error means **Chrome failed to validate the certificate of the upstream HTTPS proxy**, not that the target website (e.g. GitHub) is broken. Common causes and fixes:

1. **Wrong protocol (most common)**: local proxy clients such as Clash, V2Ray and Surge usually expose an **HTTP proxy**. Change **Upstream protocol** to `HTTP`, keep the port, and retry.
2. **The proxy really uses HTTPS but the certificate is self-signed / from a private CA**: import the issuing CA into the system trust store (macOS Keychain Access → System → certificate → Always Trust; Windows Trusted Root Certification Authorities), then fully quit and restart the browser.
3. **Certificate hostname mismatch or expired certificate**: replace it with a valid certificate, or use the proxy's HTTP port.
4. **Quick check with curl** (`-k` affects curl only and does not change browser behavior):

   ```bash
   curl -x http://127.0.0.1:8080 -I https://github.com
   curl -x https://127.0.0.1:8443 -k -I https://github.com
   ```

The extension itself cannot skip proxy certificate validation. If that capability is required, it must be implemented by a local proxy helper.

## Project layout

```
.
├── manifest.json          # MV3 manifest
├── background.js          # Service worker: apply proxy settings, handle 407 auth
├── popup.html / popup.js  # Toolbar popup
├── options.html / options.js  # Settings page
├── rule-set.html / rule-set.js  # Dedicated page for a single rule set
├── lib/store.js           # Data model, validation, storage
├── lib/pac.js             # PAC generation for domain rules
├── lib/i18n.js            # Runtime localization
├── _locales/              # UI messages and manifest descriptions for 8 languages
├── css/                   # Styles
├── icons/                 # Icons
├── docs/                  # Screenshots
├── examples/              # Import examples
└── tools/                 # Icon generation and packaging scripts
```

## Permissions

| Permission | Purpose |
| --- | --- |
| `proxy` | Change browser proxy settings |
| `storage` | Store proxy profiles and runtime status |
| `webRequest` | Observe authentication challenges |
| `webRequestAuthProvider` | Answer `onAuthRequired` in MV3 and fill proxy credentials |
| `<all_urls>` | Authentication challenges can come from any target |

## Security notes

- Settings (including proxy passwords) are stored in `chrome.storage.local`, readable only by this extension on this machine, but they are **not encrypted**. Do not store sensitive credentials on a shared computer.
- Exported JSON files also contain plain-text passwords. Move them only between trusted devices and keep them safe.
- The extension never uploads settings to any server.
- Credentials are only sent in response to proxy challenges (`details.isProxy`), and the challenger host / port is checked to avoid leaking credentials to other proxies.

## Known limitations

- **TLS version**: as described above, the extension API cannot control it; a local helper is required.
- **Proxy certificate validation**: Chrome always validates upstream HTTPS proxy certificates and the extension cannot bypass this. Use HTTP or trust self-signed certificates in the system store.
- **Credential caching**: Chrome caches proxy credentials. After switching to a profile with a different account, restart the browser if old credentials are still being used.
- **SOCKS5 authentication**: depends on browser support for SOCKS5 username / password authentication. If the proxy requires authentication but the browser does not start the auth flow, use an HTTP / HTTPS proxy.
- **Domain rules**: match hostnames only, not URL paths; rules apply only in Rules mode.
- **System proxy target**: PAC cannot switch to the system proxy by domain, so sets and the unmatched target can only use Direct or a proxy profile.
- **Incognito windows**: currently applies to regular windows only (`scope: regular`).
- **Policy lock**: if enterprise policy or another proxy extension controls proxy settings, the extension shows a notice and cannot override it.

## Development

```bash
# Regenerate icons (requires Python + Pillow)
python3 tools/make_icons.py

# Build an uploadable zip
bash tools/package.sh
```

Tested on Microsoft Edge 158 (Chromium 158): switching all four modes, enabling / disabling rule sets independently, the difference between Proxy mode and Rules mode, unmatched-rule targets (Direct / a specific profile), domain CRUD and search on set pages, single-set and all-set import / export, full configuration backup / restore, switching all 8 UI languages (including background status, popup and set pages), and 407 proxy authentication.

## Possible future work

- Local proxy helper: upstream HTTPS TLS 1.2/1.3 and per-domain system proxy
- Rule set subscriptions (periodic updates from a remote URL)
- Proxy connectivity tests
