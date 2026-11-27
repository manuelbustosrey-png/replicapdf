import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.replicapdf.app',
  appName: 'ReplicaPDF',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Para desarrollo con recarga en vivo:
    // CAP_SERVER_URL=http://192.168.1.50:5173 npm run cap:sync
    ...(process.env.CAP_SERVER_URL
      ? { url: process.env.CAP_SERVER_URL, cleartext: true }
      : {}),
  },
  android: {
    // Necesario si el backend está en http:// mientras la WebView usa https://localhost.
    allowMixedContent: true,
  },
}

export default config
