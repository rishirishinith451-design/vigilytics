import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vigilytics.app',
  appName: 'Vigilytics',
  webDir: 'dist',
  server: {
    url: 'https://vigilytics.onrender.com',
    androidScheme: 'https',
  },
};

export default config;
