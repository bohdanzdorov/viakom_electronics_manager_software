const express = require('express');
const cors = require('cors');

const componentRouter = require('./routers/componentRouter');
const coeffRouter = require('./routers/coeffRouter');
const exchangeRateRouter = require('./routers/exchangeRateRouter');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use('/api/components', componentRouter);
app.use('/api/coefficients', coeffRouter);
app.use('/api/exchange-rate', exchangeRateRouter);

app.get('/api/health', (req, res) => {
  res.status(200).json({ message: 'Server is running normally' });
});

app.use(errorHandler);

module.exports = app;
