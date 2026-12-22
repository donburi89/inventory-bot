// Env vars are loaded by the npm script (-r dotenv/config), never here: loading .env
// again would fill any key missing from .env.beta with its production value.
const express = require('express');
const cors    = require('cors');
const path    = require('path');

const submitRoute   = require('./routes/submit');
const productsRoute = require('./routes/products');
const employeesRoute = require('./routes/employees');
const { login }     = require('./bot/client');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api', submitRoute);
app.use('/api', productsRoute);
app.use('/api', employeesRoute);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

async function start() {
  try {
    await login();
    app.listen(PORT, () => {
      console.log(`🚀 Server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Startup error:', err);
    process.exit(1);
  }
}

start();
