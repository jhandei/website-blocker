// Content script for additional blocking functionality
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

(async function() {
  console.log('🔍 Content script loaded for:', window.location.href);
  
  function BLOCK_PAGE_HTML(currentUrl) {
    return `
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
              animation: fadeIn 0.5s ease-out;
            }
            @keyframes fadeIn {
              from { opacity: 0; transform: translateY(20px); }
              to { opacity: 1; transform: translateY(0); }
            }
            .icon {
              font-size: 4rem;
              margin-bottom: 20px;
              animation: pulse 2s infinite;
            }
            @keyframes pulse {
              0%, 100% { transform: scale(1); }
              50% { transform: scale(1.1); }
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
              font-size: 1.1rem;
            }
            .tips {
              background: rgba(255, 255, 255, 0.1);
              padding: 20px;
              border-radius: 10px;
              margin-top: 30px;
              text-align: left;
            }
            .tips h3 {
              margin: 0 0 15px 0;
              text-align: center;
            }
            .tips ul {
              margin: 0;
              padding-left: 20px;
            }
            .tips li {
              margin: 8px 0;
              font-size: 0.95rem;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="icon">🚫</div>
            <h1>Website Blocked</h1>
            <p>This website has been blocked to help you stay focused and productive.</p>
            <div class="url">${currentUrl}</div>
            <div class="message">Stay strong! Your future self will thank you. 💪</div>
            
            <div class="tips">
              <h3>💡 Productivity Tips</h3>
              <ul>
                <li>Take a 5-minute walk instead</li>
                <li>Drink a glass of water</li>
                <li>Do 10 push-ups or stretches</li>
                <li>Work on your important tasks</li>
                <li>Practice deep breathing</li>
              </ul>
            </div>
          </div>
        </body>
        </html>
      `;
  }

  function renderBlockPage(currentUrl) {
    console.log('🚫 BLOCKING:', currentUrl);

    try {
      window.stop();
    } catch (e) {
      console.log('Could not stop page loading:', e);
    }

    document.documentElement.style.display = 'none';
    if (document.body) {
      document.body.innerHTML = '';
    }

    document.documentElement.innerHTML = BLOCK_PAGE_HTML(currentUrl);
    document.documentElement.style.display = 'block';

    try {
      window.addEventListener('beforeunload', (e) => {
        e.preventDefault();
        return false;
      });

      const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (mutation.type === 'childList' && mutation.target === document.documentElement) {
            if (!document.querySelector('.container')) {
              location.reload();
            }
          }
        });
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: false
      });

      console.log('✅ Site blocked successfully');
    } catch (observerError) {
      console.log('Observer setup failed (but blocking still works):', observerError);
    }
  }

  // Content scripts run in an isolated world, so patching history.pushState here would
  // never observe the page's own calls. Polling is the reliable option, and it is only
  // installed on hosts that actually have a path rule.
  function installUrlWatcher(blockedSites) {
    let lastUrl = window.location.href;
    let timer = null;

    const check = () => {
      const url = window.location.href;
      if (url === lastUrl) return;
      lastUrl = url;

      if (BlockMatcher.matchesUrl(url, blockedSites)) {
        if (timer !== null) clearInterval(timer);
        window.removeEventListener('popstate', check);
        window.removeEventListener('hashchange', check);
        renderBlockPage(url);
      }
    };

    timer = setInterval(check, 400);
    window.addEventListener('popstate', check);
    window.addEventListener('hashchange', check);

    console.log('👀 Watching for in-app navigation on', window.location.hostname);
  }

  try {
    // Get current settings with enhanced error handling
    const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled']);
    const blockedSites = result.blockedSites || [];
    const isEnabled = result.isEnabled !== false;
    
    console.log('📋 Blocked sites:', blockedSites, 'Enabled:', isEnabled);
    
    if (!isEnabled) {
      console.log('🔓 Blocking is disabled');
      return;
    }
    
    // Check if current site should be blocked
    const isBlocked = BlockMatcher.matchesUrl(window.location.href, blockedSites);

    if (isBlocked) {
      renderBlockPage(window.location.href);
      return;
    }

    // Not blocked right now. If this host has any path rule, the user can still navigate
    // into a blocked path without a page load (YouTube -> /shorts is client-side routing,
    // so neither DNR nor document_start fires). Watch for that.
    console.log('✅ Site is not blocked:', window.location.hostname);
    if (BlockMatcher.hostHasPathRule(window.location.hostname, blockedSites)) {
      installUrlWatcher(blockedSites);
    }
  } catch (error) {
    console.error('❌ Content script error:', error);
    // Even if there's an error, try to block common problematic sites
    const hostname = window.location.hostname.toLowerCase();
    if (hostname.includes('youtube.com')) {
      try {
        window.stop();
      } catch (e) {}
      document.documentElement.innerHTML = '<h1 style="text-align:center;margin-top:50px;font-family:sans-serif;">Site Blocked</h1>';
    }
  }
})(); 