import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // 1. Vercel deployment detection:
  // Vercel sets VERCEL="1", VERCEL_ENV ("production" | "preview" | "development"), and CI="1" in Node process.env.
  // We check these standard variables and any VITE_VERCEL / VITE_VERCEL_ENV overrides.
  const isVercelBuild = !!(
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV ||
    process.env.VITE_VERCEL === '1' ||
    process.env.VITE_VERCEL_ENV ||
    process.env.VITE_IS_DEPLOYED === 'true'
  );

  // 2. Build-time configuration validation when running in cloud deployment (Vercel):
  // When building for a deployed cloud environment, we validate environment variables immediately.
  // Every cloud deployment strictly REQUIRES an explicit VITE_APP_ENV ("production" or "staging").
  // We do NOT infer DORMEX application environment identity from Vercel platform environment (VERCEL_ENV).
  // Missing or invalid VITE_APP_ENV strictly fails closed to prevent unintended cross-environment behavior.
  if (isVercelBuild && mode === 'production') {
    const appEnv = (process.env.VITE_APP_ENV || '').trim().toLowerCase();
    const validEnvs = ['production', 'staging'];

    if (!appEnv) {
      throw new Error(
        'FATAL_BUILD_ERROR: Vercel deployment build requires an explicit VITE_APP_ENV ("production" or "staging"). Build aborted.'
      );
    }

    if (!validEnvs.includes(appEnv)) {
      throw new Error(
        `FATAL_BUILD_ERROR: Invalid VITE_APP_ENV '${appEnv}'. Cloud deployments must be one of: ${validEnvs.join(', ')}. Build aborted.`
      );
    }

    if (appEnv === 'staging') {
      const apiBaseUrl = (process.env.VITE_API_BASE_URL || '').trim();
      if (!apiBaseUrl) {
        throw new Error(
          'FATAL_BUILD_ERROR: Vercel staging deployment requires an explicit VITE_API_BASE_URL pointing to the staging backend. Build aborted.'
        );
      }

      let parsed: URL;
      try {
        parsed = new URL(apiBaseUrl);
      } catch {
        throw new Error(`FATAL_BUILD_ERROR: Malformed VITE_API_BASE_URL '${apiBaseUrl}'. Build aborted.`);
      }

      const host = parsed.hostname.toLowerCase();
      const forbiddenProdHosts = ['dormex-api.onrender.com', 'dormex-api-s4qq.onrender.com', 'dormex.sit.ac.in', 'dormex-api.sit.ac.in'];
      if (forbiddenProdHosts.some(ph => host === ph || host.endsWith(`.${ph}`))) {
        throw new Error(
          `FATAL_BUILD_ERROR: Vercel staging deployment cannot configure VITE_API_BASE_URL targeting production backend '${host}'. Build aborted.`
        );
      }
    }
  }

  return {
    define: {
      ...(mode === 'test' ? {} : {
        __DORMEX_IS_CLOUD_DEPLOYED__: JSON.stringify(isVercelBuild),
        __DORMEX_VITE_APP_ENV__: JSON.stringify(process.env.VITE_APP_ENV || ''),
        __DORMEX_VITE_API_BASE_URL__: JSON.stringify(process.env.VITE_API_BASE_URL || ''),
      }),
    },
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
        '/health': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist/client',
    },
    test: {
      hookTimeout: 120000,
      testTimeout: 60000,
      maxWorkers: 4,
    },
  };
});
