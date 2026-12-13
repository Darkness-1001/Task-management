require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');
const pool = require('./index');

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await pool.query('SELECT pg_advisory_xact_lock(781230149);\n' + schema);
}

module.exports = initializeDatabase;

if (require.main === module) {
  initializeDatabase().then(() => {
    console.log('Đã cập nhật cấu trúc cơ sở dữ liệu TaskFlow.');
  }).catch((error) => {
    console.error('Không thể khởi tạo cơ sở dữ liệu:', error.message);
    process.exitCode = 1;
  }).finally(() => pool.end());
}
