import Joi from 'joi';

export const testConfig = Object.freeze({
  databaseUrl: 'postgresql://localhost/namirims_test',
  nodeEnv: 'test',
  devOtpBypass: false,
  jwtSecret: 'test-only-jwt-secret-not-for-production',
  internalApiKey: 'test-internal-api-key',
  aeApiUrl: 'http://127.0.0.1:8000',
  aeTimeoutMs: 5000,
  port: 4000,
  cookieName: 'namirims_session',
});

export function readConfig(env = process.env) {
  const { value, error } = Joi.object({
    DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).required(),
    NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
    DEV_OTP_BYPASS: Joi.boolean().default(false),
    GOOGLE_CLIENT_ID: Joi.string().trim().pattern(/^[\w-]+\.apps\.googleusercontent\.com$/).allow(''),
    WAHA_BUSINESS_PHONE: Joi.string().trim().pattern(/^62\d{8,13}$/).allow(''),
    JWT_SECRET: Joi.when('NODE_ENV', {
      is: 'production',
      then: Joi.string().min(32).required(),
      otherwise: Joi.string().min(32).default('dev-only-jwt-secret-not-for-production'),
    }),
    INTERNAL_API_KEY: Joi.when('NODE_ENV', {
      is: 'production',
      then: Joi.string().min(1).required(),
      otherwise: Joi.string().min(1).default('dev-only-internal-api-key'),
    }),
    AE_API_URL: Joi.when('NODE_ENV', {
      is: 'production',
      then: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
      otherwise: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://ae-api:8000'),
    }),
    AE_TIMEOUT_MS: Joi.number().integer().min(100).max(60000).default(5000),
    PORT: Joi.number().integer().min(1).max(65535).default(4000),
    COOKIE_NAME: Joi.string().pattern(/^[A-Za-z0-9_-]+$/).default('namirims_session'),
  }).unknown(true).validate(env, { abortEarly: false });
  if (error) throw new Error(`Invalid configuration: ${error.details.map(({ path }) => path.join('.')).join(', ')}`);
  if (value.NODE_ENV === 'production' && value.DEV_OTP_BYPASS) {
    throw new Error('DEV_OTP_BYPASS is forbidden in production.');
  }
  return {
    databaseUrl: value.DATABASE_URL,
    nodeEnv: value.NODE_ENV,
    devOtpBypass: value.DEV_OTP_BYPASS,
    googleClientId: value.GOOGLE_CLIENT_ID || null,
    waBusinessPhone: value.WAHA_BUSINESS_PHONE || null,
    jwtSecret: value.JWT_SECRET,
    internalApiKey: value.INTERNAL_API_KEY,
    aeApiUrl: value.AE_API_URL,
    aeTimeoutMs: value.AE_TIMEOUT_MS,
    port: value.PORT,
    cookieName: value.COOKIE_NAME,
  };
}
