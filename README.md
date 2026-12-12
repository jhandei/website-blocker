# 🚫 Website Blocker Extension

A powerful browser extension that helps you stay focused and productive by blocking access to distracting websites like YouTube, social media, and other time-wasting sites.

**🌐 Compatible with:** Chrome, Brave, Edge, and other Chromium-based browsers

## ✨ Features

- **🎯 Smart Blocking**: Blocks entire domains including all subdomains
- **🔐 Password Protection**: Optional password to prevent disabling or removing blocked sites
- **🔄 Easy Toggle**: Quickly enable/disable blocking with one click
- **🎯 Smart Detection**: Automatically detects and prefills the current website
- **➕ Add Sites**: Simple interface to add new websites to block
- **🗂️ Manage Lists**: View and remove blocked websites easily
- **🎨 Beautiful UI**: Modern, clean interface with a productivity-focused design
- **💭 Motivational Messages**: Encouraging messages when sites are blocked
- **🔒 Escalating Lockout**: Failed password attempts trigger progressively longer lockouts instead of ever disabling protection
- **⚡ Fast & Lightweight**: Uses Chrome's latest blocking technology for optimal performance

## 🚀 Installation

### For Chrome, Brave, Edge & Other Chromium Browsers

#### Method 1: Load Unpacked Extension (Recommended)

**For Chrome:**
1. Open Chrome and go to `chrome://extensions/`
2. Toggle "Developer mode" ON (top right corner)
3. Click "Load unpacked" → Select the `youtube-blocker` folder
4. Extension installed! 🎉

**For Brave:**
1. Open Brave and go to `brave://extensions/`
2. Toggle "Developer mode" ON (top right corner)  
3. Click "Load unpacked" → Select the `youtube-blocker` folder
4. Extension installed! 🎉

**For Edge:**
1. Open Edge and go to `edge://extensions/`
2. Toggle "Developer mode" ON (left sidebar)
3. Click "Load unpacked" → Select the `youtube-blocker` folder
4. Extension installed! 🎉

#### Method 2: Pack and Install
1. Go to your browser's extensions page
2. Click "Pack extension" → Select the `youtube-blocker` folder
3. Install the generated `.crx` file

#### Pin the Extension (Recommended)
- Click the puzzle icon in your browser's toolbar
- Find "Website Blocker" and click the pin icon 📌

## 📱 Usage

### Getting Started

1. **Click the Extension Icon**: Look for the 🚫 icon in your Chrome toolbar
2. **Default Setup**: YouTube is blocked by default to get you started
3. **Toggle Blocking**: Use the toggle switch to enable/disable blocking

### Adding Websites to Block

1. Open the extension popup
2. **Smart Detection**: The current website is automatically detected and prefilled!
3. **Manual Entry**: Or type any website domain (e.g., `facebook.com`, `twitter.com`) 
4. **Quick Add**: Click "Add" or press Enter
5. **Refresh Detection**: Click 🔄 to re-detect the current website
6. The website will be immediately blocked

### Blocking a path instead of a whole site

Entries may include a path, so you can block part of a site while leaving the rest usable:

| Entry | Blocks |
|---|---|
| `youtube.com` | The entire site, including subdomains |
| `youtube.com/shorts` | `/shorts` and everything under it — the rest of YouTube still works |
| `youtube.com/shorts/**` | Same as above; a trailing `/**` or `/*` is optional |
| `youtube.com/watch` | Watch pages, including `?v=…` URLs |
| `reddit.com/r/*/comments` | Comment pages in any subreddit — `*` matches within one path segment |

Matching is case-insensitive and applies to subdomains, so `youtube.com/shorts` also
covers `m.youtube.com/shorts`. A path must match up to a segment boundary, so
`youtube.com/shorts` does not block `youtube.com/shortsomething`.

Path rules that contain `*` are enforced by the in-page content script rather than at the
network layer, so on a site that navigates client-side the block appears a moment after
the URL changes rather than preventing the request.

### Managing Blocked Sites

- **View All Blocked Sites**: See the complete list in the extension popup
- **Remove Sites**: Click the "Remove" button next to any website
- **Bulk Management**: Add multiple sites by repeating the add process

### Enabling/Disabling

- Use the toggle switch in the popup to quickly enable or disable all blocking
- When disabled, you can access all websites normally
- Settings are saved and will persist across browser sessions
- **With password protection**: Disabling requires entering your password

### 🔐 Password Protection

**Setting Up Password Protection:**
1. Click "Set Password" in the extension popup
2. Enter a password (minimum 4 characters)
3. Password protection is now active!

**What Password Protection Does:**
- **Prevents disabling**: Requires password to turn off blocking
- **Prevents removal**: Requires password to remove websites from blocked list
- **Adding sites**: Still allowed without password (helps build good habits)

**Managing Your Password:**
- **Change Password**: Click "Change Password" → Enter current → Set new password
- **Remove Protection**: Click "Change Password" → Enter current → Choose "Remove password" → takes effect after a 15-minute mandatory wait (see Password Hardening below), not instantly
- **Forgot Your Password?**: Use the "Forgot password?" link in the password prompt to start a recovery flow — a mandatory 1-hour delay, after which you can remove password protection yourself

**Security Notes:**
- Password is hashed and stored locally in your browser
- Only you can access or reset it
- Wrong passwords never remove or disable protection — repeated failures trigger an escalating time-based lockout instead (see Password Hardening below)
- If you've genuinely forgotten your password, the "Forgot password?" recovery flow (1-hour mandatory delay) is the only way to remove protection without the password itself

### 🔐 Password Hardening

The extension enforces security through escalating lockout and delayed actions:

- **Escalating Lockout**: Failed password attempts trigger progressively longer lockout periods, replacing the old emergency override system
- **15-Minute Mandatory Wait**: Disabling blocking, removing sites, or removing password protection requires a 15-minute waiting period after the action is requested—providing time to reconsider irreversible changes
- **1-Hour Forgot-Password Recovery**: If you forget your password, a 1-hour recovery delay is enforced before you can reset it, preventing unauthorized access attempts

## 🛠️ How It Works

The extension uses the latest **Manifest V3** technology with:

- **Declarative Net Request API**: For efficient, permission-based blocking
- **Content Scripts**: For immediate page blocking and custom messages  
- **Background Service Worker**: For real-time rule management
- **Chrome Storage API**: For syncing settings across devices
- **Cross-Browser Compatibility**: Optimized for Chrome, Brave, Edge, and other Chromium browsers

## 🎨 Blocked Page Features

When you try to visit a blocked site, you'll see:

- 🚫 **Clear blocking message**: Know immediately why the page is blocked
- 💪 **Motivational content**: Encouraging messages to keep you focused
- 💡 **Productivity tips**: Suggestions for better activities
- 🎯 **Beautiful design**: Calming gradient background to reduce frustration

## 🔧 Customization

### Adding Your Own Sites

Common sites you might want to block:
- `youtube.com` (already included)
- `facebook.com`
- `twitter.com` / `x.com`
- `instagram.com`
- `tiktok.com`
- `reddit.com`
- `netflix.com`
- `twitch.tv`

### Domain Matching

The extension automatically handles:
- **Subdomains**: Blocking `youtube.com` also blocks `www.youtube.com`, `m.youtube.com`, etc.
- **Protocols**: Works with both `http://` and `https://`
- **URL cleaning**: Automatically removes `www.` and protocols from your input

## ⏰ Site Access Scheduler

Control when you can access blocked sites with daily time windows:

- **Per-Site Scheduling**: Set a daily allowed window for each blocked site (e.g., "9am–5pm only")
- **Works on Paths Too**: A path rule such as `youtube.com/shorts` gets its own schedule, independent of any rule for the whole domain
- **Instant Disable**: Turning a schedule off takes effect immediately
- **Next-Day Activation**: When password protection is enabled, turning on a schedule (or editing an existing one) takes effect starting the next day—preventing last-minute changes to bypass protection

## 🛡️ Privacy & Permissions

This extension:
- ✅ **Stores data locally**: All settings saved in Chrome's sync storage
- ✅ **No external servers**: Everything runs locally on your device
- ✅ **No tracking**: No analytics or user tracking
- ✅ **Minimal permissions**: Only requests necessary permissions for blocking

### Required Permissions:
- `storage`: Save your blocked sites list
- `tabs`: Monitor page navigation
- `declarativeNetRequest`: Block requests to specified sites
- `alarms`: Apply delayed unlocks and schedule changes even while the popup is closed

## 🐛 Troubleshooting

### Extension Not Working?

1. **Check if enabled**: Make sure the toggle is switched on
2. **Reload the extension**: Go to your browser's extensions page and click the reload button
   - Chrome: `chrome://extensions/`
   - Brave: `brave://extensions/`
   - Edge: `edge://extensions/`
3. **Check permissions**: Ensure all permissions are granted
4. **Clear and re-add sites**: Try removing and re-adding problematic domains

### Site Still Loading?

1. **Check domain format**: Use just the domain (e.g., `youtube.com`, not `https://www.youtube.com`)
2. **Try variations**: Some sites use multiple domains
3. **Reload the page**: Changes take effect on next page load

### Can't Access Extension Settings?

1. **Check if pinned**: Look for the extension icon in the toolbar
2. **Developer mode**: Ensure developer mode is still enabled
3. **Reinstall**: Remove and reload the extension

## 🔄 Updates & Maintenance

To update the extension:
1. Download the latest version
2. Go to your browser's extensions page (`chrome://extensions/`, `brave://extensions/`, `edge://extensions/`)
3. Click the reload button for "Website Blocker"

## 📝 Version History

- **v1.0**: Initial release with YouTube blocking and custom site management

## 🤝 Contributing

Found a bug or want to suggest a feature? This extension is designed to be simple and effective. Common feature requests:

- ⏰ **Time-based blocking**: ✅ **IMPLEMENTED!** Set a daily allowed window per site
- 📊 **Usage statistics**: Track time saved by blocking
- ✅ **Password protection**: ✅ **IMPLEMENTED!** Require password to disable blocking
- 📱 **Mobile sync**: Sync with mobile browsers
- 🏢 **Workplace mode**: Enhanced blocking for office environments
- 📈 **Analytics dashboard**: Track your productivity improvements

## 📄 License

This project is open source and available under the MIT License.

---

**Stay focused, stay productive! 🎯**

*Remember: The goal isn't to restrict yourself permanently, but to build better habits and increase intentional internet usage.* 