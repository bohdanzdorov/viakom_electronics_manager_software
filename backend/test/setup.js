// Runs before every test file, before any app module is loaded.
// Dummy credentials so services take their "real API" code paths; the HTTP
// calls themselves are intercepted by nock (see setupAfterEnv.js).
process.env.NODE_ENV = 'test';
process.env.GROQ_API_KEY = 'test-groq-key';
process.env.MOUSER_API_KEY = 'test-mouser-key';
process.env.TME_TOKEN = 'test-tme-token';
process.env.TME_APP_SECRET = 'test-tme-secret';
process.env.DIGIKEY_CLIENT_ID = 'test-digikey-id';
process.env.DIGIKEY_CLIENT_SECRET = 'test-digikey-secret';
