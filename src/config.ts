const env = (key: string): string | undefined => {
  const v = process.env[key]?.trim();
  return v ? v : undefined;
};

/** Read env lazily so `.env` changes in tests / resets are always reflected. */
export const appConfig = {
  port: () => Number(env('PORT') ?? 3000),
  publicBaseUrl: () => env('PUBLIC_BASE_URL')?.replace(/\/+$/, ''),

  twilio: () => ({
    accountSid: env('TWILIO_ACCOUNT_SID'),
    authToken: env('TWILIO_AUTH_TOKEN'),
    phoneNumber: env('TWILIO_PHONE_NUMBER'),
  }),

  /** Which env vars are missing for real outbound calls (empty = live). */
  missingTwilioConfig: (): string[] => {
    const missing: string[] = [];
    if (!env('TWILIO_ACCOUNT_SID')) missing.push('TWILIO_ACCOUNT_SID');
    if (!env('TWILIO_AUTH_TOKEN')) missing.push('TWILIO_AUTH_TOKEN');
    if (!env('TWILIO_PHONE_NUMBER')) missing.push('TWILIO_PHONE_NUMBER');
    const base = env('PUBLIC_BASE_URL');
    if (!base || !/^https:\/\//i.test(base)) missing.push('PUBLIC_BASE_URL (https)');
    return missing;
  },
  twilioLive: () => appConfig.missingTwilioConfig().length === 0,

  /** Signature validation is on whenever an auth token is configured, unless explicitly disabled. */
  validateSignature: () => Boolean(env('TWILIO_AUTH_TOKEN')) && env('TWILIO_VALIDATE_SIGNATURE') !== 'false',

  demoTargetPhone: () => env('DEMO_TARGET_PHONE') ?? '+15550100001',
  autoCallFarmer: () => env('AUTO_CALL_FARMER') === 'true',

  openai: () => ({
    apiKey: env('OPENAI_API_KEY'),
    model: env('OPENAI_MODEL') ?? 'gpt-4o-mini',
    baseURL: env('OPENAI_BASE_URL'),
  }),
  aiLive: () => Boolean(env('OPENAI_API_KEY')),

  voice: () => ({
    ttsProvider: env('TTS_PROVIDER'),
    voice: env('TTS_VOICE'),
    language: env('TTS_LANGUAGE') ?? 'en-US',
    transcriptionProvider: env('TRANSCRIPTION_PROVIDER'),
  }),
};

