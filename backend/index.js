const dotenv = require('dotenv');
const cron = require('node-cron');

dotenv.config();

const app = require('./src/app');
const { fetchRateFromNBU } = require('./src/controllers/exchangeRateController');
const { describeStorage } = require('./src/services/coefficientStore');

const port = process.env.PORT || 3000;

// Schedule fetching NBU exchange rates every day at 16:00 Kyiv time
cron.schedule('0 16 * * *', () => {
  console.log('Running scheduled daily NBU exchange rate fetch (16:00 Kyiv time)');
  fetchRateFromNBU();
}, {
  scheduled: true,
  timezone: "Europe/Kyiv"
});

app.listen(port, () => {
  console.log('Server is running on port: ' + port);
  console.log(describeStorage());
});
