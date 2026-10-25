const http = require('http');

const options = {
  hostname: 'localhost',
  port: process.env.PORT || 3921,
  path: '/healthz',
  method: 'GET',
  timeout: 5000,
};

const req = http.request(options, res => {
  let data = '';
  res.on('data', chunk => {
    data += chunk;
  });
  res.on('end', () => {
    try {
      const health = JSON.parse(data);
      if (health.status === 'healthy' || health.status === 'degraded') {
        process.exit(0);
      } else {
        console.error('Health check failed:', health.status);
        process.exit(1);
      }
    } catch (e) {
      console.error('Failed to parse health response:', e.message);
      process.exit(1);
    }
  });
});

req.on('error', e => {
  console.error('Health check request failed:', e.message);
  process.exit(1);
});

req.on('timeout', () => {
  console.error('Health check timeout');
  req.destroy();
  process.exit(1);
});

req.end();
