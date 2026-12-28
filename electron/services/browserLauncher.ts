import { Browser, chromium, LaunchOptions } from 'playwright';

let cachedChannel: 'chromium' | 'msedge' | 'chrome' | null = null;

export async function launchChromiumBrowser(headless: boolean): Promise<Browser> {
  const baseOpts: LaunchOptions = {
    headless,
    args: [
      '--disable-dev-shm-usage',
      '--no-sandbox',
      ...(!headless ? ['--start-maximized'] : []),
    ],
  };

  if (cachedChannel === 'chromium') {
    return chromium.launch(baseOpts);
  }
  if (cachedChannel === 'msedge' || cachedChannel === 'chrome') {
    return chromium.launch({ ...baseOpts, channel: cachedChannel });
  }

  try {
    const b = await chromium.launch(baseOpts);
    cachedChannel = 'chromium';
    return b;
  } catch {
    for (const channel of ['msedge', 'chrome'] as const) {
      try {
        const b = await chromium.launch({ ...baseOpts, channel });
        cachedChannel = channel;
        return b;
      } catch {
        // Try next available browser channel
      }
    }
    throw new Error(
      'No Chromium, Microsoft Edge, or Google Chrome browser could be launched. Run "npx playwright install chromium".'
    );
  }
}
