import Joi from 'joi';

export function readConfig(env = process.env) {
  const { value, error } = Joi.object({
    DATABASE_URL: Joi.string().uri({ scheme: ['postgres', 'postgresql'] }).required(),
    NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
    DEV_OTP_BYPASS: Joi.boolean().default(false),
  }).unknown(true).validate(env, { abortEarly: false });
  if (error) throw new Error(`Invalid configuration: ${error.details.map(({ path }) => path.join('.')).join(', ')}`);
  if (value.NODE_ENV === 'production' && value.DEV_OTP_BYPASS) {
    throw new Error('DEV_OTP_BYPASS is forbidden in production.');
  }
  return { databaseUrl: value.DATABASE_URL, nodeEnv: value.NODE_ENV, devOtpBypass: value.DEV_OTP_BYPASS };
}
