function cleanDomain(site) {
  return site
    .replace(/^(https?:\/\/)?(www\.)?/i, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

function hostnameMatchesDomain(hostname, domain) {
  const h = hostname.toLowerCase();
  const d = cleanDomain(domain);
  return h === d || h.endsWith('.' + d);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cleanDomain, hostnameMatchesDomain };
}
