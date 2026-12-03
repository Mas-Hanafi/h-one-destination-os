import { seedDemoThemePark } from './demo-theme-park.seed.ts';

const url =
  process.env.DATABASE_URL ??
  process.env.DATABASE_ADMIN_URL ??
  'postgresql://hone_app:hone_app_secret@localhost:5432/hone_destination_os';

seedDemoThemePark(url)
  .then(() => {
    console.log('[db:seed] H One - Theme Park pilot seed completed idempotently.');
  })
  .catch((err) => {
    console.error('[db:seed] Failed:', err);
    process.exit(1);
  });
