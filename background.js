// Background script for Website Blocker extension
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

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
    updateBlockingRules();
  } catch (error) {
    console.error('Installation error:', error);
    // Fallback initialization
    await chrome.storage.sync.set({ 
      blockedSites: DEFAULT_BLOCKED_SITES,
      isEnabled: true,
      browserInfo: 'unknown'
    });
    updateBlockingRules();
  }
});

// Listen for storage changes and update rules
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && (changes.blockedSites || changes.isEnabled)) {
    updateBlockingRules();
  }
});

// Update declarative net request rules
async function updateBlockingRules() {
  try {
    const { blockedSites = [], isEnabled = true } = await chrome.storage.sync.get(['blockedSites', 'isEnabled']);
    
    console.log('Updating blocking rules for Chromium browsers (Chrome/Brave/Edge). Sites:', blockedSites, 'Enabled:', isEnabled);
    
    // Get existing rules to clear them properly
    let existingRuleIds = [];
    try {
      const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
      existingRuleIds = existingRules.map(rule => rule.id);
      console.log('Found existing rule IDs:', existingRuleIds);
    } catch (getRulesError) {
      console.warn('Could not get existing rules:', getRulesError);
    }
    
    // Clear existing rules with proper IDs
    if (existingRuleIds.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          removeRuleIds: existingRuleIds
        });
        console.log('✅ Cleared', existingRuleIds.length, 'existing rules');
      } catch (clearError) {
        console.warn('Could not clear some existing rules:', clearError);
        // Try to clear with a broader range as fallback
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
    
    // Create new blocking rules with guaranteed unique IDs
    const rules = [];
    let ruleId = 1; // Start with ID 1 and increment for each rule
    
    blockedSites.forEach((site, index) => {
      // Remove protocol and www if present
      const cleanSite = site.replace(/^(https?:\/\/)?(www\.)?/, '');
      
      // Rule for subdomains (*.example.com)
      rules.push({
        id: ruleId++,
        priority: 1,
        action: { type: "block" },
        condition: {
          urlFilter: `*://*.${cleanSite}/*`,
          resourceTypes: ["main_frame"]
        }
      });
      
      // Rule for exact domain (example.com)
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
    
    // Add rules with better error handling
    if (rules.length > 0) {
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({
          addRules: rules
        });
        console.log('✅ Blocking rules updated successfully:', rules.length, 'rules for', blockedSites.length, 'sites');
        console.log('Rule IDs used:', rules.map(r => r.id));
      } catch (addError) {
        console.error('❌ Error adding new rules:', addError);
        
        // Try adding rules one by one to identify problematic rules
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
    // If declarativeNetRequest fails (can happen in some Chromium browsers), fall back to content scripts
    console.log('Falling back to content script blocking for maximum compatibility');
  }
}

// Handle tab updates to show blocking message (Enhanced for all Chromium browsers)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    try {
      const { blockedSites = [], isEnabled = true } = await chrome.storage.sync.get(['blockedSites', 'isEnabled']);
      
      if (isEnabled && isBlocked(tab.url, blockedSites)) {
        console.log('🚫 Blocking URL:', tab.url);
        
        // Inject blocking message with enhanced compatibility
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: showBlockedMessage,
            args: [tab.url]
          });
          console.log('✅ Successfully injected blocking message');
        } catch (injectError) {
          console.error('❌ Error injecting script (this can happen in some browsers):', injectError);
          // Some browsers might block script injection, but content script should still work
        }
      }
    } catch (error) {
      console.error('Error in tab update handler:', error);
    }
  }
});

// Check if URL is blocked
function isBlocked(url, blockedSites) {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.toLowerCase();
    
    return blockedSites.some(site => {
      const cleanSite = site.replace(/^(https?:\/\/)?(www\.)?/, '').toLowerCase();
      return hostname === cleanSite || hostname.endsWith('.' + cleanSite);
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