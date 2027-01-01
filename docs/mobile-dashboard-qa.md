# Mobile dashboard and ticket review

The branch `fix/dashboard-mobile-performance-tickets` addresses mobile layout, shared navigation overhead and long member and staff ticket screens. The PR targets main for review. No database migration or bot release is required. Related issues #6 and #7 also cover other member profile and staff workflows and remain open.

## What changed

- The later hero style made the desktop banner visible inside a phone grid with no banner row. That created extra columns. Only desktop now defines and shows that area.
- Home reuses the server reads for navigation. Other staff pages request a small guild summary. Member pages avoid staff calls, and load account activity on demand. Home defers offscreen bot snapshots.
- Member tickets show the active conversation first. Past tickets expand five at a time. The conversation renders the newest 20 messages first. Staff can switch among chat, actions, notes and details without losing a draft.
- Member replies now use the existing portal handler. The staff form sends the field its handler reads. The ticket creation audit checks the TypeScript handler used in production. The duplicate JavaScript handler has been removed.

## Reproduce locally

Use Node 22, Python 3 and Chromium. The test starts the production build on loopback port 3194. Its service fixtures and public placeholder values are for local testing only.

```sh
npm ci
npm run verify
NEXT_PUBLIC_SUPABASE_URL=https://fixture.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=fixture npm run build
npx playwright install chromium
npm run test:dashboard
```

Set `CHROMIUM_PATH` to use an installed Chromium executable. The browser checks cover widths from 320 to 1440 CSS pixels, navigation, queue filters and ticket views, draft retention, member history, ticket creation and reply permissions. The test blocks external browser traffic and substitutes Discord and Supabase responses in the local server.

## Local measurements

Baseline was main at `55f820f`. Both builds used a 412 × 768 Chromium viewport, one active ticket, 12 past tickets and a 32-message thread.

| Measurement | Baseline | Branch |
| --- | ---: | ---: |
| Width of the attention card in a 384 px column | 34 px | 384 px |
| Width of the stats grid | 0 px | 384 px |
| Initial navigation requests on Home | 4 | 0 |
| Member reply box, pixels from top | 3,811 | 610 |
| Staff reply box, pixels from top | 18,114 | 563 |
| First-load JavaScript for the ticket queue | 209 kB | 105 kB |
| First-load JavaScript for standalone staff tickets | 206 kB | 102 kB |

The JavaScript figures come from the Next.js build report and exclude chunks loaded later. Real Discord message delivery, production latency and Samsung Internet on a physical phone remain unverified. Review the Vercel preview before release. No changes to production are part of this PR.
