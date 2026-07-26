// Content script for additional blocking functionality
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

(async function() {
  console.log('🔍 Content script loaded for:', window.location.href);
  
  try {
    // Get current settings with enhanced error handling
    const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'schedules']);
    const blockedSites = result.blockedSites || [];
    const isEnabled = result.isEnabled !== false;
    const schedules = result.schedules || {};

    console.log('📋 Blocked sites:', blockedSites, 'Enabled:', isEnabled);

    if (!isEnabled) {
      console.log('🔓 Blocking is disabled');
      return;
    }

    const currentUrl = window.location.href;
    const hostname = window.location.hostname.toLowerCase();

    console.log('🌐 Checking hostname:', hostname);

    const isBlocked = blockedSites.some((site) => {
      if (!hostnameMatchesDomain(hostname, site)) return false;
      const cleanSite = cleanDomain(site);
      const allowed = isSiteAllowedBySchedule(schedules[cleanSite], new Date());
      console.log(`🔍 Checking ${cleanSite} against ${hostname}: matched, allowed-by-schedule=${allowed}`);
      return !allowed;
    });
    
    if (isBlocked) {
      console.log('🚫 BLOCKING SITE:', hostname);
      
      // Immediately stop page loading (important for all browsers)
      try {
        window.stop();
      } catch (e) {
        console.log('Could not stop page loading:', e);
      }
      
      // Prevent any content from loading
      document.documentElement.style.display = 'none';
      
      // Additional blocking layer for enhanced security
      if (document.body) {
        document.body.innerHTML = '';
      }
    
      // Show blocked message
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
        
      document.documentElement.style.display = 'block';
      
      // Additional protection - prevent navigation attempts
      try {
        window.addEventListener('beforeunload', (e) => {
          e.preventDefault();
          return false;
        });
        
        // Block any attempts to change the page content
        const observer = new MutationObserver((mutations) => {
          mutations.forEach((mutation) => {
            if (mutation.type === 'childList' && mutation.target === document.documentElement) {
              // If someone tries to replace our blocking page, restore it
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
    } else {
      console.log('✅ Site is not blocked:', hostname);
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