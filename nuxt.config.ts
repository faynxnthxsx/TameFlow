// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  vite: {
    server: {
      allowedHosts: true
    }
  },

  app: {
    pageTransition: false,
    layoutTransition: false
  },

  runtimeConfig: {
    lineLoginChannelId: process.env.LINE_LOGIN_CHANNEL_ID,
    lineLoginChannelSecret: process.env.LINE_LOGIN_CHANNEL_SECRET,
    lineBotChannelAccessToken: process.env.LINE_BOT_CHANNEL_ACCESS_TOKEN,
    cronSecret: process.env.CRON_SECRET,
    public: {
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || ''
    }
  },

  modules: [
    '@nuxtjs/tailwindcss',
    '@nuxtjs/supabase',
    '@pinia/nuxt',
    '@vueuse/nuxt',
    '@nuxtjs/i18n',
    'nuxt-security'
  ],

  tailwindcss: {
    cssPath: '~/assets/css/main.css'
  },

  supabase: {
    // Route protection is handled by our own middleware in Phase 1
    // (app/middleware/auth.global.ts), not the module's built-in redirect.
    redirectOptions: {
      login: '/login',
      callback: '/confirm',
      exclude: ['/**']
    }
  },

  security: {
    rateLimiter: {
      tokensPerInterval: 100,
      interval: 60000,
      throwError: true
    },
    
    headers: {
      contentSecurityPolicy: {
        'img-src': ["'self'", 'data:', 'https://ieorzmqmqjqrbeqlzjqd.supabase.co', 'https://*.googleusercontent.com']
      }
    }
  },

  i18n: {
    locales: [
      { code: 'en', name: 'English', file: 'en.json' },
      { code: 'th', name: 'ไทย', file: 'th.json' },
      { code: 'ja', name: '日本語', file: 'ja.json' }
    ],
    langDir: '../i18n/locales',
    defaultLocale: 'en',
    strategy: 'no_prefix'
  }
})