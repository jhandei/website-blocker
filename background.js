importScripts('lib/domain.js', 'lib/schedule.js', 'lib/pending.js');

// Background script for Website Blocker extension
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

const PERIODIC_ALARM_NAME = 'websiteBlockerPeriodicCheck';

function ensurePeriodicAlarm() {
  chrome.alarms.create(PERIODIC_ALARM_NAME, { periodInMinutes: 1 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PERIODIC_ALARM_NAME) {
    applyDuePendingUnlocks()
      .then(() => promoteDueSchedules())
      .then(() => updateBlockingRules());
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensurePeriodicAlarm();
  applyDuePendingUnlocks()
    .then(() => promoteDueSchedules())
    .then(() => updateBlockingRules());
});

// Apply any pending mandatory-wait-timer unlock actions whose delay has elapsed
async function applyDuePendingUnlocks() {
  const { pendingUnlocks = [] } = await chrome.storage.sync.get(['pendingUnlocks']);
  if (pendingUnlocks.length === 0) return;

  const now = Date.now();
  const due = pendingUnlocks.filter((item) => isDue(item.readyAt, now));
  if (due.length === 0) return;

  const remaining = pendingUnlocks.filter((item) => !isDue(item.readyAt, now));

  let disableRequested = false;
  let removePasswordRequested = false;
  const sitesToRemove = [];
  for (const item of due) {
    if (item.type === 'disable') disableRequested = true;
    if (item.type === 'removePassword') removePasswordRequested = true;
    if (item.type === 'removeSite' && item.site) sitesToRemove.push(item.site);
  }

  const { blockedSites = [] } = await chrome.storage.sync.get(['blockedSites']);
  const updates = { pendingUnlocks: remaining };
  if (disableRequested) updates.isEnabled = false;
  if (sitesToRemove.length > 0) {
    updates.blockedSites = blockedSites.filter((site) => !sitesToRemove.includes(site));

    // Also clear any live/staged schedule data for the removed sites so a
    // re-added site later doesn't inherit a stale schedule.
    const { schedules = {}, pendingSchedules = {} } =
      await chrome.storage.sync.get(['schedules', 'pendingSchedules']);
    const nextSchedules = { ...schedules };
    const nextPendingSchedules = { ...pendingSchedules };
    for (const site of sitesToRemove) {
      const domain = cleanDomain(site);
      delete nextSchedules[domain];
      delete nextPendingSchedules[domain];
    }
    updates.schedules = nextSchedules;
    updates.pendingSchedules = nextPendingSchedules;
  }
  await chrome.storage.sync.set(updates);

  if (removePasswordRequested) {
    await chrome.storage.sync.remove(['passwordHash', 'passwordFailCount', 'passwordLockoutUntil']);
  }

  console.log('✅ Applied', due.length, 'due pending unlock(s):', due.map((item) => item.type));
}

// Promote any staged per-site schedule changes whose effective date has arrived
// from `pendingSchedules` into the live `schedules` key.
async function promoteDueSchedules() {
  const { pendingSchedules = {}, schedules = {} } =
    await chrome.storage.sync.get(['pendingSchedules', 'schedules']);
  const domains = Object.keys(pendingSchedules);
  if (domains.length === 0) return;

  const today = todayDateString();
  const nextSchedules = { ...schedules };
  const nextPending = { ...pendingSchedules };
  let changed = false;

  for (const domain of domains) {
    const pending = pendingSchedules[domain];
    if (isDateDue(pending.effectiveDate, today)) {
      nextSchedules[domain] = { enabled: pending.enabled, start: pending.start, end: pending.end };
      delete nextPending[domain];
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.sync.set({ schedules: nextSchedules, pendingSchedules: nextPending });
    console.log('✅ Promoted schedule(s) for:', domains.filter((d) => !nextPending[d]));
  }
}

// Browser detection for optimized experience
const getBrowserInfo = () => {
  const userAgent = navigator.userAgent;
  if (userAgent.includes('Brave')) return 'brave';
  if (userAgent.includes('Edge')) return 'edge';
  if (userAgent.includes('Chrome')) return 'chrome';
  return 'chromium';
};

// Default blocked websites
const DEFAULT_BLOCKED_SITES = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com'
];

// Initialize extension
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const browserInfo = getBrowserInfo();
    console.log(`🌐 Extension installed on: ${browserInfo}`);
    
    // Set default blocked sites if none exist
    const result = await chrome.storage.sync.get(['blockedSites', 'browserInfo']);
    if (!result.blockedSites) {
      await chrome.storage.sync.set({ 
        blockedSites: DEFAULT_BLOCKED_SITES,
        isEnabled: true,
        browserInfo: browserInfo
      });
    }
    
    // Update blocking rules
    ensurePeriodicAlarm();
    updateBlockingRules();
  } catch (error) {
    console.error('Installation error:', error);
    // Fallback initialization
    await chrome.storage.sync.set({
      blockedSites: DEFAULT_BLOCKED_SITES,
      isEnabled: true,
      browserInfo: 'unknown'
    });
    ensurePeriodicAlarm();
    updateBlockingRules();
  }
});

// Listen for storage changes and update rules
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && (changes.blockedSites || changes.isEnabled || changes.schedules)) {
    updateBlockingRules();
  }
});

// Update declarative net request rules
async function updateBlockingRules() {
  try {
    const { blockedSites = [], isEnabled = true, schedules = {} } =
      await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);

    console.log('Updating blocking rules for Chromium browsers (Chrome/Brave/Edge). Sites:', blockedSites, 'Enabled:', isEnabled);

    let existingRuleIds = [];
    try {
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      existingRuleIds = existingRules.map(rule => rule.id);
      console.log('Found existing rule IDs:', existingRuleIds);
    } catch (getRulesError) {
      console.warn('Could not get existing rules:', getRulesError);
    }

    if (existingRuleIds.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: existingRuleIds
        });
        console.log('✅ Cleared', existingRuleIds.length, 'existing rules');
      } catch (clearError) {
        console.warn('Could not clear some existing rules:', clearError);
        try {
          await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: Array.from({ length: 2000 }, (_, i) => i + 1)
          });
        } catch (fallbackClearError) {
          console.warn('Fallback clear also failed:', fallbackClearError);
        }
      }
    }

    if (!isEnabled || blockedSites.length === 0) {
      console.log('Blocking disabled or no sites to block');
      return;
    }

    const now = new Date();
    const rules = [];
    let ruleId = 1;

    blockedSites.forEach((site) => {
      const cleanSite = cleanDomain(site);

      if (isSiteAllowedBySchedule(schedules[cleanSite], now)) {
        console.log('⏰ Skipping block rule for', cleanSite, '- inside its allowed window');
        return;
      }

      rules.push({
        id: ruleId++,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: `*://*.${cleanSite}/*`,
          resourceTypes: ["main_frame"]
        }
      });

      rules.push({
        id: ruleId++,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: `*://${cleanSite}/*`,
          resourceTypes: ["main_frame"]
        }
      });
    });

    if (rules.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          addRules: rules
        });
        console.log('✅ Blocking rules updated successfully:', rules.length, 'rules for', blockedSites.length, 'sites');
        console.log('Rule IDs used:', rules.map(r => r.id));
      } catch (addError) {
        console.error('❌ Error adding new rules:', addError);
        console.log('Attempting to add rules individually...');
        let successCount = 0;
        for (const rule of rules) {
          try {
            await chrome.declarativeNetRequest.updateDynamicRules({
              addRules: [rule]
            });
            successCount++;
          } catch (individualError) {
            console.error(`Failed to add rule ${rule.id}:`, individualError);
          }
        }
        console.log(`✅ Successfully added ${successCount}/${rules.length} rules individually`);
      }
    }
  } catch (error) {
    console.error('❌ Error updating blocking rules:', error);
    console.log('Falling back to content script blocking for maximum compatibility');
  }
}

// Handle tab updates to show blocking message (Enhanced for all Chromium browsers)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    try {
      const { blockedSites = [], isEnabled = true, schedules = {} } =
        await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);

      if (isEnabled && isUrlCurrentlyBlocked(tab.url, blockedSites, schedules)) {
        console.log('🚫 Blocking URL:', tab.url);

        try {
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: showBlockedMessage,
            args: [tab.url]
          });
          console.log('✅ Successfully injected blocking message');
        } catch (injectError) {
          console.error('❌ Error injecting script (this can happen in some browsers):', injectError);
        }
      }
    } catch (error) {
      console.error('Error in tab update handler:', error);
    }
  }
});

function isUrlCurrentlyBlocked(url, blockedSites, schedules) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return blockedSites.some((site) => {
      if (!hostnameMatchesDomain(hostname, site)) return false;
      const cleanSite = cleanDomain(site);
      return !isSiteAllowedBySchedule(schedules[cleanSite], new Date());
    });
  } catch (error) {
    return false;
  }
}

// Function to be injected into blocked pages
function showBlockedMessage(blockedUrl) {
  document.documentElement.innerHTML = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Site Blocked</title>
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          display: flex;
          justify-content: center;
          align-items: center;
          min-height: 100vh;
          margin: 0;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
        }
        .container {
          text-align: center;
          padding: 40px;
          background: rgba(255, 255, 255, 0.1);
          border-radius: 20px;
          backdrop-filter: blur(10px);
          box-shadow: 0 20px 40px rgba(0, 0, 0, 0.1);
          max-width: 500px;
        }
        .icon {
          font-size: 4rem;
          margin-bottom: 20px;
        }
        h1 {
          margin: 0 0 20px 0;
          font-size: 2.5rem;
          font-weight: 300;
        }
        p {
          margin: 0 0 30px 0;
          font-size: 1.2rem;
          opacity: 0.9;
          line-height: 1.6;
        }
        .url {
          background: rgba(255, 255, 255, 0.2);
          padding: 10px 20px;
          border-radius: 10px;
          font-family: monospace;
          font-size: 0.9rem;
          margin: 20px 0;
          word-break: break-all;
        }
        .message {
          font-style: italic;
          opacity: 0.8;
          margin-top: 20px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="icon">🚫</div>
        <h1>Website Blocked</h1>
        <p>This website has been blocked to help you stay focused and productive.</p>
        <div class="url">${blockedUrl}</div>
        <div class="message">Stay strong! Your future self will thank you. 💪</div>
      </div>
    </body>
    </html>
  `;
} 