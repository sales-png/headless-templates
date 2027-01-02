// The repo's e2e tests, pointed at the servers started by server.sh.
import { defineConfig } from '@playwright/test';
import base from '../../../playwright.config';

export default defineConfig({
  ...base,
  testDir: '../../../tests/e2e',
  outputDir: '/tmp/run-headless-templates/test-results',
  reporter: 'list',
  webServer: undefined,
  use: {
    ...base.use,
    baseURL: `http://localhost:${process.env.PORT || 3000}`,
    trace: 'off',
    ignoreHTTPSErrors: true,
    launchOptions: {
      executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium',
      args: [
        '--no-proxy-server',
        `--host-resolver-rules=MAP www.wixapis.com:443 127.0.0.1:${process.env.MOCK_WIX_PORT || 4443}`,
      ],
    },
  },
});
