import 'dotenv/config';

const env = process.env;

export const config = {
  demoMode: env.DEMO_MODE === 'true',
  port: Number(env.PORT || 4000),
  // Public URL that customers open for payment links / receipts (must be reachable from their phones in production)
  publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  dbPath: env.DB_PATH || './data/bolokhata.db',
  jwtSecret: env.JWT_SECRET || 'dev-only-change-me-' + 'bolokhata',
  jwtExpiresIn: env.JWT_EXPIRES_IN || '30d',

  creditDays: Number(env.CREDIT_DAYS || 7),
  // After the first day-7 reminder, repeat every N hours until settled (0 = only once)
  reminderRepeatHours: Number(env.REMINDER_REPEAT_HOURS || 24),
  reminderCron: env.REMINDER_CRON || '*/15 * * * *',

  voiceProvider: env.VOICE_PROVIDER || (env.OPENAI_API_KEY ? 'openai' : 'wispr'),
  openai: {
    apiKey: env.OPENAI_API_KEY || '',
    transcriptionModel: 'gpt-transcribe',
    transcriptionUrl: 'https://api.openai.com/v1/audio/transcriptions',
    timeoutMs: 45000,
  },

  wispr: {
    apiKey: env.WISPR_API_KEY || '',
    url: env.WISPR_API_URL || 'https://platform-api.wisprflow.ai/api/v1/dash/api',
  },

  ai: {
    provider: env.AI_PROVIDER || (env.OPENAI_API_KEY ? 'openai' : env.ANTHROPIC_API_KEY ? 'claude' : 'rules'),
    openaiModel: env.OPENAI_BILLING_MODEL || 'gpt-6.2-sol',
    openaiUrl: 'https://api.openai.com/v1/responses',
    timeoutMs: 25000,
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    model: env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
  },

  payments: {
    // 'razorpay' (real) or 'simulated'
    provider: env.DEMO_MODE !== 'true' && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET ? 'razorpay' : 'simulated',
    razorpayKeyId: env.RAZORPAY_KEY_ID || '',
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || env.SIM_WEBHOOK_SECRET || 'sim-webhook-secret',
  },

  messaging: {
    // 'twilio' (real SMS / WhatsApp) or 'simulated'
    provider: env.DEMO_MODE !== 'true' && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN ? 'twilio' : 'simulated',
    twilioSid: env.TWILIO_ACCOUNT_SID || '',
    twilioToken: env.TWILIO_AUTH_TOKEN || '',
    smsFrom: env.TWILIO_SMS_FROM || '',
    whatsappFrom: env.TWILIO_WHATSAPP_FROM || '',
  },
};

export const isTest = env.NODE_ENV === 'test';
