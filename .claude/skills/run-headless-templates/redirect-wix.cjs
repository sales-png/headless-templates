// Loaded into Next.js with NODE_OPTIONS=--require. Sends TLS connections for
// www.wixapis.com to the local mock. Patching tls.connect (rather than fetch)
// is what makes it work in middleware too: the edge sandbox has its own fetch.
const tls = require('node:tls');
const port = Number(process.env.MOCK_WIX_PORT || 4443);
const realConnect = tls.connect;

tls.connect = function connect(...args) {
  const options = args[0];
  const host = options && typeof options === 'object' && (options.servername || options.host);
  if (host !== 'www.wixapis.com') return realConnect.apply(this, args);
  return realConnect.call(
    this,
    { ...options, host: '127.0.0.1', port, rejectUnauthorized: false },
    ...args.slice(1)
  );
};
