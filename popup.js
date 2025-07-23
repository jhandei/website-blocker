// Popup script for Website Blocker extension
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

document.addEventListener('DOMContentLoaded', async () => {
  const enableToggle = document.getElementById('enableToggle');
  const websiteInput = document.getElementById('websiteInput');
  const addBtn = document.getElementById('addBtn');
  const sitesList = document.getElementById('sitesList');
  const status = document.getElementById('status');
  
  // Load current settings
  await loadSettings();
  
  // Event listeners
  enableToggle.addEventListener('click', toggleBlocking);
  addBtn.addEventListener('click', addWebsite);
  websiteInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addWebsite();
    }
  });
  
  // Load and display current settings
  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'browserInfo']);
      const blockedSites = result.blockedSites || [];
      const isEnabled = result.isEnabled !== false;
      const browserInfo = result.browserInfo || 'unknown';
      
      console.log(`🌐 Extension running on: ${browserInfo}`);
      
      // Update toggle
      enableToggle.classList.toggle('active', isEnabled);
      
      // Display blocked sites
      displayBlockedSites(blockedSites);
      
      // Show browser-specific tips if needed
      if (browserInfo === 'brave' && blockedSites.length === 0) {
        showStatus('Brave detected! Extension optimized for enhanced security.', 'success');
      } else if (browserInfo === 'chrome' && blockedSites.length === 0) {
        showStatus('Chrome detected! Extension ready to boost your productivity.', 'success');
      }
    } catch (error) {
      showStatus('Error loading settings', 'error');
      console.error('Error loading settings:', error);
    }
  }
  
  // Toggle blocking on/off
  async function toggleBlocking() {
    try {
      const result = await chrome.storage.sync.get(['isEnabled']);
      const currentState = result.isEnabled !== false;
      const newState = !currentState;
      
      await chrome.storage.sync.set({ isEnabled: newState });
      enableToggle.classList.toggle('active', newState);
      
      showStatus(
        newState ? 'Blocking enabled!' : 'Blocking disabled!',
        'success'
      );
    } catch (error) {
      showStatus('Error toggling blocking', 'error');
      console.error('Error toggling blocking:', error);
    }
  }
  
  // Add a new website to block
  async function addWebsite() {
    console.log('addWebsite called'); // Debug log
    const website = websiteInput.value.trim();
    
    if (!website) {
      showStatus('Please enter a website to block', 'error');
      return;
    }
    
    // Clean up the input (remove protocol, www, trailing slash)
    const cleanWebsite = website
      .replace(/^(https?:\/\/)?(www\.)?/, '')
      .replace(/\/$/, '')
      .toLowerCase();
    
    console.log('Cleaned website:', cleanWebsite); // Debug log
    
    if (!isValidDomain(cleanWebsite)) {
      showStatus('Please enter a valid domain (e.g., example.com)', 'error');
      return;
    }
    
    try {
      console.log('Getting storage...'); // Debug log
      const result = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = result.blockedSites || [];
      console.log('Current blocked sites:', blockedSites); // Debug log
      
      if (blockedSites.includes(cleanWebsite)) {
        showStatus('Website is already blocked!', 'error');
        return;
      }
      
      blockedSites.push(cleanWebsite);
      console.log('Saving updated sites:', blockedSites); // Debug log
      await chrome.storage.sync.set({ blockedSites });
      
      websiteInput.value = '';
      displayBlockedSites(blockedSites);
      showStatus(`Added ${cleanWebsite} to blocked list!`, 'success');
    } catch (error) {
      showStatus('Error adding website: ' + error.message, 'error');
      console.error('Error adding website:', error);
    }
  }
  
  // Remove a website from the blocked list
  async function removeWebsite(website) {
    console.log('removeWebsite called for:', website); // Debug log
    try {
      const result = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = result.blockedSites || [];
      console.log('Before removal:', blockedSites); // Debug log
      
      const updatedSites = blockedSites.filter(site => site !== website);
      console.log('After removal:', updatedSites); // Debug log
      
      await chrome.storage.sync.set({ blockedSites: updatedSites });
      displayBlockedSites(updatedSites);
      showStatus(`Removed ${website} from blocked list!`, 'success');
    } catch (error) {
      showStatus('Error removing website: ' + error.message, 'error');
      console.error('Error removing website:', error);
    }
  }
  
  // Display the list of blocked sites
  function displayBlockedSites(sites) {
    if (sites.length === 0) {
      sitesList.innerHTML = '<div class="empty-state">No websites blocked yet</div>';
      return;
    }
    
    sitesList.innerHTML = sites
      .map(site => `
        <div class="site-item">
          <span class="site-name">${site}</span>
          <button class="btn btn-danger" data-site="${site}">Remove</button>
        </div>
      `)
      .join('');
    
    // Add event listeners to remove buttons
    const removeButtons = sitesList.querySelectorAll('.btn-danger');
    removeButtons.forEach(button => {
      button.addEventListener('click', (e) => {
        const site = e.target.getAttribute('data-site');
        if (site) {
          removeWebsite(site);
        }
      });
    });
  }
  
  // Show status message
  function showStatus(message, type) {
    status.textContent = message;
    status.className = `status ${type}`;
    status.style.display = 'block';
    
    setTimeout(() => {
      status.style.display = 'none';
    }, 3000);
  }
  
  // Validate domain format
  function isValidDomain(domain) {
    const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    return domainRegex.test(domain) && domain.includes('.');
  }
  
  // Note: removeWebsite is now called via event listeners, not globally
}); 