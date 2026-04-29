// Popup script for Website Blocker extension
// Compatible with Chrome, Brave, Edge, and other Chromium-based browsers

document.addEventListener('DOMContentLoaded', async () => {
  const enableToggle = document.getElementById('enableToggle');
  const websiteInput = document.getElementById('websiteInput');
  const addBtn = document.getElementById('addBtn');
  const sitesList = document.getElementById('sitesList');
  const status = document.getElementById('status');
  const passwordBtn = document.getElementById('passwordBtn');
  const passwordStatus = document.getElementById('passwordStatus');
  const passwordModal = document.getElementById('passwordModal');
  const passwordInput = document.getElementById('passwordInput');
  const modalConfirm = document.getElementById('modalConfirm');
  const modalCancel = document.getElementById('modalCancel');
  const modalTitle = document.getElementById('modalTitle');
  const modalStatus = document.getElementById('modalStatus');
  const refreshBtn = document.getElementById('refreshBtn');
  
  // Load current settings
  await loadSettings();
  
  // Prefill current website
  await prefillCurrentWebsite();
  
  // Event listeners
  enableToggle.addEventListener('click', handleToggleClick);
  addBtn.addEventListener('click', addWebsite);
  refreshBtn.addEventListener('click', refreshCurrentSite);
  passwordBtn.addEventListener('click', handlePasswordBtn);
  modalConfirm.addEventListener('click', handleModalConfirm);
  modalCancel.addEventListener('click', closeModal);
  websiteInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addWebsite();
    }
  });
  
  // Clear styling when user starts typing
  websiteInput.addEventListener('input', () => {
    if (websiteInput.style.borderLeft) {
      websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
      websiteInput.style.borderLeft = '';
      
      const currentSiteHint = document.getElementById('currentSiteHint');
      if (currentSiteHint) {
        currentSiteHint.style.display = 'none';
      }
    }
  });
  
  // Modal functionality
  passwordModal.addEventListener('click', (e) => {
    if (e.target === passwordModal) {
      closeModal();
    }
  });
  
  passwordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      handleModalConfirm();
    }
  });
  
  // Load and display current settings
  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get(['blockedSites', 'isEnabled', 'browserInfo', 'passwordHash']);
      const blockedSites = result.blockedSites || [];
      const isEnabled = result.isEnabled !== false;
      const browserInfo = result.browserInfo || 'unknown';
      const hasPassword = !!result.passwordHash;
      
      console.log(`🌐 Extension running on: ${browserInfo}`);
      
      // Update toggle
      enableToggle.classList.toggle('active', isEnabled);
      
      // Display blocked sites
      displayBlockedSites(blockedSites);
      
      // Update password status
      updatePasswordStatus(hasPassword);
      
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
  
  // Handle toggle click (with password protection)
  async function handleToggleClick() {
    try {
      const result = await chrome.storage.sync.get(['isEnabled', 'passwordHash']);
      const currentState = result.isEnabled !== false;
      const hasPassword = !!result.passwordHash;
      
      // If disabling and password is set, require password
      if (currentState && hasPassword) {
        await showPasswordModal('Disable Blocking', 'Enter password to disable website blocking:');
        // If we get here, password was correct, proceed with toggle
        await toggleBlocking();
      } else {
        // No password required for enabling, or no password set
        await toggleBlocking();
      }
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error: ' + error.message, 'error');
        console.error('Error in toggle handler:', error);
      }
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
      websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
      websiteInput.style.borderLeft = '';
      
      // Hide current site hint
      const currentSiteHint = document.getElementById('currentSiteHint');
      if (currentSiteHint) {
        currentSiteHint.style.display = 'none';
      }
      
      displayBlockedSites(blockedSites);
      showStatus(`Added ${cleanWebsite} to blocked list!`, 'success');
    } catch (error) {
      showStatus('Error adding website: ' + error.message, 'error');
      console.error('Error adding website:', error);
    }
  }
  
  // Remove a website from the blocked list (with password protection)
  async function removeWebsite(website) {
    console.log('removeWebsite called for:', website); // Debug log
    try {
      const result = await chrome.storage.sync.get(['passwordHash']);
      const hasPassword = !!result.passwordHash;
      
      // If password is set, require it for removal
      if (hasPassword) {
        await showPasswordModal('Remove Website', `Enter password to remove ${website}:`);
        // If we get here, password was correct
      }
      
      // Proceed with removal
      const blockedResult = await chrome.storage.sync.get(['blockedSites']);
      const blockedSites = blockedResult.blockedSites || [];
      console.log('Before removal:', blockedSites); // Debug log
      
      const updatedSites = blockedSites.filter(site => site !== website);
      console.log('After removal:', updatedSites); // Debug log
      
      await chrome.storage.sync.set({ blockedSites: updatedSites });
      displayBlockedSites(updatedSites);
      showStatus(`Removed ${website} from blocked list!`, 'success');
    } catch (error) {
      if (error.message !== 'Password prompt cancelled') {
        showStatus('Error removing website: ' + error.message, 'error');
        console.error('Error removing website:', error);
      }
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
  
  // Password management functions
  async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  
  async function verifyPassword(password) {
    const result = await chrome.storage.sync.get(['passwordHash']);
    if (!result.passwordHash) return false;
    
    const inputHash = await hashPassword(password);
    return inputHash === result.passwordHash;
  }
  
  async function setPassword(password) {
    const hash = await hashPassword(password);
    await chrome.storage.sync.set({ passwordHash: hash });
  }
  
  async function removePassword() {
    await chrome.storage.sync.remove(['passwordHash']);
  }
  
  // Password UI functions
  function updatePasswordStatus(hasPassword) {
    if (hasPassword) {
      passwordStatus.textContent = '🔒 Password protection enabled';
      passwordStatus.style.color = '#4CAF50';
      passwordBtn.textContent = 'Change Password';
    } else {
      passwordStatus.textContent = '🔓 No password protection';
      passwordStatus.style.color = '#ff9800';
      passwordBtn.textContent = 'Set Password';
    }
  }
  
  async function handlePasswordBtn() {
    const result = await chrome.storage.sync.get(['passwordHash']);
    const hasPassword = !!result.passwordHash;
    
    if (hasPassword) {
      // Change or remove password
      try {
        await showPasswordModal('Current Password', 'Enter your current password:');
        // Password verified, show options
        const action = confirm('Password verified!\n\nOK = Change password\nCancel = Remove password');
        if (action) {
          // Change password
          const newPassword = prompt('Enter new password:');
          if (newPassword && newPassword.length >= 4) {
            await setPassword(newPassword);
            updatePasswordStatus(true);
            showStatus('Password changed successfully!', 'success');
          } else if (newPassword !== null) {
            showStatus('Password must be at least 4 characters', 'error');
          }
        } else {
          // Remove password
          await removePassword();
          updatePasswordStatus(false);
          showStatus('Password protection removed', 'success');
        }
      } catch (error) {
        if (error.message !== 'Password prompt cancelled') {
          showStatus('Error: ' + error.message, 'error');
        }
      }
    } else {
      // Set new password
      const password = prompt('Set a password to protect this extension:\n(minimum 4 characters)');
      if (password && password.length >= 4) {
        await setPassword(password);
        updatePasswordStatus(true);
        showStatus('Password protection enabled!', 'success');
      } else if (password !== null) {
        showStatus('Password must be at least 4 characters', 'error');
      }
    }
  }
  
  // Modal functions
  let currentModalResolve = null;
  let currentModalReject = null;
  
  function showPasswordModal(title, message) {
    return new Promise((resolve, reject) => {
      currentModalResolve = resolve;
      currentModalReject = reject;
      
      modalTitle.textContent = title;
      passwordInput.placeholder = message || 'Enter password';
      passwordInput.value = '';
      modalStatus.style.display = 'none';
      passwordModal.style.display = 'block';
      passwordInput.focus();
    });
  }
  
  function closeModal() {
    passwordModal.style.display = 'none';
    if (currentModalReject) {
      currentModalReject(new Error('Password prompt cancelled'));
      currentModalReject = null;
      currentModalResolve = null;
    }
  }
  
  async function handleModalConfirm() {
    const password = passwordInput.value;
    if (!password) {
      modalStatus.textContent = 'Please enter a password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
      return;
    }
    
    try {
      const isValid = await verifyPassword(password);
      if (isValid) {
        // Reset failed attempts on successful login
        await chrome.storage.sync.remove(['failedAttempts']);
        passwordModal.style.display = 'none';
        if (currentModalResolve) {
          currentModalResolve(true);
          currentModalResolve = null;
          currentModalReject = null;
        }
      } else {
        // Track failed attempts
        const result = await chrome.storage.sync.get(['failedAttempts']);
        const failedAttempts = (result.failedAttempts || 0) + 1;
        await chrome.storage.sync.set({ failedAttempts });
        
        modalStatus.textContent = `Incorrect password (${failedAttempts}/5 attempts)`;
        modalStatus.className = 'status error';
        modalStatus.style.display = 'block';
        passwordInput.value = '';
        passwordInput.focus();
        
        // Emergency override after 5 failed attempts
        if (failedAttempts >= 5) {
          const override = confirm(
            '5 failed password attempts.\n\n' +
            'Emergency Override:\n' +
            'OK = Disable password protection\n' +
            'Cancel = Keep trying'
          );
          if (override) {
            await removePassword();
            await chrome.storage.sync.remove(['failedAttempts']);
            passwordModal.style.display = 'none';
            updatePasswordStatus(false);
            showStatus('Password protection disabled via emergency override', 'error');
            if (currentModalResolve) {
              currentModalResolve(true);
              currentModalResolve = null;
              currentModalReject = null;
            }
          } else {
            await chrome.storage.sync.set({ failedAttempts: 0 });
          }
        }
      }
    } catch (error) {
      modalStatus.textContent = 'Error verifying password';
      modalStatus.className = 'status error';
      modalStatus.style.display = 'block';
    }
  }
  
     // Refresh current site detection
  async function refreshCurrentSite() {
    // Clear current input and styling
    websiteInput.value = '';
    websiteInput.style.background = 'rgba(255, 255, 255, 0.9)';
    websiteInput.style.borderLeft = '';
    websiteInput.placeholder = 'Detecting current website...';
    
    const currentSiteHint = document.getElementById('currentSiteHint');
    if (currentSiteHint) {
      currentSiteHint.style.display = 'none';
    }
    
    // Re-detect current website
    await prefillCurrentWebsite();
  }

   // Prefill current website hostname
  async function prefillCurrentWebsite() {
    try {
      // Get the current active tab
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (tab && tab.url) {
        const url = new URL(tab.url);
        const hostname = url.hostname.toLowerCase();
        
        // Skip chrome:// and extension:// URLs
        if (hostname.startsWith('chrome') || hostname.startsWith('extension') || hostname === '') {
          return;
        }
        
        // Clean the hostname (remove www.)
        const cleanHostname = hostname.replace(/^www\./, '');
        
        // Check if it's already blocked
        const result = await chrome.storage.sync.get(['blockedSites']);
        const blockedSites = result.blockedSites || [];
        const isAlreadyBlocked = blockedSites.some(site => {
          const cleanSite = site.replace(/^(https?:\/\/)?(www\.)?/, '').toLowerCase();
          return cleanSite === cleanHostname || hostname === cleanSite;
        });
        
        if (isAlreadyBlocked) {
          // Show that current site is already blocked
          websiteInput.placeholder = `${cleanHostname} (already blocked)`;
          websiteInput.style.background = 'rgba(244, 67, 54, 0.1)';
          websiteInput.style.borderLeft = '3px solid #f44336';
        } else {
          // Prefill with current hostname
          websiteInput.value = cleanHostname;
          websiteInput.placeholder = 'e.g., facebook.com, twitter.com';
          websiteInput.style.background = 'rgba(76, 175, 80, 0.1)';
          websiteInput.style.borderLeft = '3px solid #4CAF50';
          
          // Show hint about current site
          const currentSiteHint = document.getElementById('currentSiteHint');
          if (currentSiteHint) {
            currentSiteHint.style.display = 'flex';
            const hintText = currentSiteHint.querySelector('.hint-text');
            if (hintText) {
              hintText.textContent = `Current website (${cleanHostname}) detected and prefilled!`;
            }
          }
          
          // Show helpful message
          showStatus(`Ready to block current site: ${cleanHostname}`, 'success');
        }
        
        console.log(`🌐 Current site: ${cleanHostname} (blocked: ${isAlreadyBlocked})`);
      }
    } catch (error) {
      console.log('Could not get current tab info:', error);
      // This is normal when popup is opened from extensions page
    }
  }
  
  // Make functions globally accessible for event handlers
  window.removeWebsite = removeWebsite;
}); 