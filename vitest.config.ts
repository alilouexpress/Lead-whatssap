import path from 'path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './setupTests.ts',
    css: false,
    // Token factice explicite. Vite chargerait sinon `.env.local`, et les tests
    // dépendraient du secret réel du poste — irreproductibles ailleurs, et la
    // vraie valeur apparaîtrait dans le diff d'une assertion en échec.
    env: {
      VITE_WHATSAPP_TOKEN: 'vitest-token-0123456789abcdef',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      reportsDirectory: './coverage',
      // `whatsapp-server/server.js` est couvert par __tests__/whatsapp-server/ :
      // il est importé sans ouvrir de session ni prendre le port 3001. En
      // revanche `gemini.js` est remplacé dans les tests — il n'est réellement
      // exerçable que contre l'API Google — et l'API PHP (backend) a son propre
      // harnais, backend/test-api.php.
      include: [
        'components/**/*.tsx',
        'services/**/*.ts',
        'translations.ts',
        'App.tsx',
        'whatsapp-server/server.js',
      ],
      exclude: ['**/*.d.ts', 'index.tsx'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
