import dns from 'node:dns';

dns.setServers((process.env.LOADTEST_DNS_SERVERS || '1.1.1.1,8.8.8.8').split(','));

const originalLookup = dns.lookup;

dns.lookup = (hostname, options, callback) => {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const opts = options || {};
  const family = opts.family || 0;

  const finish = (addrs) => {
    if (!addrs || addrs.length === 0) {
      return originalLookup(hostname, opts, callback);
    }
    if (opts.all) {
      return callback(
        null,
        addrs.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
      );
    }
    const chosen = addrs[0];
    return callback(null, chosen, chosen.includes(':') ? 6 : 4);
  };

  const collect = (err4, addrs4) => {
    const a4 = family === 6 ? [] : (addrs4 || []);
    if (family === 4) return finish(a4);
    dns.resolve6(hostname, (err6, addrs6) => {
      const a6 = family === 6 ? (addrs6 || []) : [];
      finish([...a4, ...a6]);
    });
  };

  dns.resolve4(hostname, collect);
};
