const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

module.exports = {
  ROOT,
  CONFIG: path.join(ROOT, 'config'),
  MODULES_YML: path.join(ROOT, 'modules'),
  SERVERS: path.join(ROOT, 'servers'),
  ASSETS: path.join(ROOT, 'assets'),
  DATA: path.join(ROOT, 'data'),
  LOGS: path.join(ROOT, 'logs'),
  LOCALES: path.join(ROOT, 'locales'),
  SRC_MODULES: path.join(ROOT, 'src', 'modules'),
};
