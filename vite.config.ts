import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        // Échouer plutôt que glisser silencieusement de port : sans ceci, Vite
        // prend le port libre suivant — 3001, celui du serveur WhatsApp que
        // services/apiConfig.ts interroge.
        // Attention, ceci ne couvre pas tout sous Windows : si un autre
        // processus écoute déjà sur 0.0.0.0:3000, le bind réussit quand même
        // (deux LISTENING sur le même port), Vite annonce « ready » et c'est
        // l'autre application qui répond dans le navigateur. Vérifier avec
        // `netstat -ano | grep :3000` avant de conclure que LeadsUp est servi.
        strictPort: true,
        host: '0.0.0.0',
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
