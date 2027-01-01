// Exercise the production build, including the actual route handlers, with
// synthetic identities. All external services are replaced in this test only.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const port = '3194';
const url = 'http://127.0.0.1:' + port;
const guild = '100000000000000001';
const home = '/dashboard/' + guild;
const errors = [];
const phone = { width: 412, height: 768 };

async function session(browser, role) {
  const page = await browser.newPage({ baseURL: url, viewport: phone, isMobile: true, hasTouch: true });
  const calls = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  await page.context().addCookies([
    { name: 'discord_access_token', value: 'fixture-' + role, url },
    { name: 'dank_selected_guild_id', value: guild, url },
  ]);
  await page.routeWebSocket('**/*', ws => ws.close());
  await page.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin !== url) return route.abort();
    if (target.pathname.startsWith('/api/')) calls.push(target.pathname + target.search);
    if (/analytics|leveling/.test(target.pathname)) return route.fulfill({ json: { ok: false } });
    return route.continue();
  });
  return { page, calls };
}

async function fits(page, selector) {
  const rect = await page.locator(selector).boundingBox();
  const navbar = page.locator('.ds-tabbar:visible').first();
  const nav = await navbar.count() ? await navbar.boundingBox() : null;
  assert(rect && rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width + 1, selector + ' overflows');
  assert(rect.y >= 0 && rect.y + rect.height <= (nav?.y ?? page.viewportSize().height) + 1,
    selector + ' behind navigation or below fold at ' + JSON.stringify(rect));
  return Math.round(rect.y);
}

async function staff(browser) {
  const { page, calls } = await session(browser, 'staff');
  await page.goto(home);
  await page.locator('.ds-home-needs').waitFor();
  assert(!calls.some(path => /analytics|leveling/.test(path)), 'Offscreen snapshots must wait');
  for (const width of [412, 320, 360, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    const box = selector => page.locator(selector).boundingBox();
    const area = await box('.ds-home');
    const stats = await box('.ds-home-stats');
    const needs = await box('.ds-home-needs');
    assert.equal(await page.locator('.ds-home-hero').isVisible(), width >= 1024);
    assert.equal(stats.width, area.width);
    if (width < 1024) {
      assert.equal(needs.width, area.width);
      assert(needs.y + needs.height <= stats.y);
    } else {
      assert(needs.width >= area.width * 0.45);
    }
    const cards = await page.locator('.ds-stat').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()));
    assert.equal(cards.length, 4);
    cards.forEach((card, i) => {
      assert(card.width > 110);
      assert(cards.slice(i+1).every(other => other.x >= card.right || other.y >= card.bottom), 'Overlapping stats');
    });
    console.log('Home', width, 'px. Needs', needs.width, 'Stats', stats.width);
  }
  assert(!calls.some(path => /^\/api\/(servers|staff\/dashboard|auth\/me|dashboard\/(summary|protection))/.test(path)), calls.join());
  await page.setViewportSize(phone);
  calls.length = 0;
  await page.locator('.ds-need-row a').first().click();
  await page.waitForURL('**/tickets?t=42');
  const reply = page.getByLabel('Reply to member');
  await reply.waitFor();
  console.log('Staff reply at', await fits(page, '#conversation textarea:visible'), 'px. Requests', calls);
  assert.equal(calls.filter(path => path.startsWith('/api/dashboard/summary')).length, 1);
  assert(!calls.some(path => /staff\/dashboard|categories/.test(path)));
  assert.equal(await page.locator('.ds-tix-queue').isVisible(), false);
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({width, height: 768});
    await fits(page, '#conversation textarea:visible');
    await fits(page, '#conversation button[type=submit]');
  }
  await page.setViewportSize({width: 360, height: 640});
  await fits(page, '#conversation button[type=submit]');
  await page.setViewportSize(phone);
  await reply.fill('Saved draft');
  assert.equal(await page.locator('#conversation button[type=submit]').evaluate(
    button => getComputedStyle(button).color), 'rgb(13, 24, 4)');
  const tab = name => page.locator('.ds-ticket-nav').getByText(name).click();
  await tab('Details');
  await page.getByLabel('Show ticket details').selectOption('transcripts');
  await page.getByText('Export HTML').waitFor();
  await tab('Notes');
  await page.locator('#notes').waitFor();
  await tab('Actions');
  await page.getByText('Verification actions').waitFor();
  await tab('Chat');
  assert.equal(await reply.inputValue(), 'Saved draft');
  await page.locator('#conversation summary').first().click();
  await page.getByPlaceholder('Search messages…').fill('number 11');
  await page.getByText('Message number 11', { exact: true }).waitFor();
  await page.getByPlaceholder('Search messages…').fill('');
  await page.locator('#conversation summary').first().click();
  const response = page.waitForResponse(r => r.url().endsWith('/api/tickets/42/reply'));
  await page.locator('#conversation').getByRole('button', {name: 'Send', exact: true}).click();
  const result = await response;
  assert(result.ok(), await result.text());
  assert.equal((await result.json()).message.content, 'Saved draft');
  await page.getByText('← Back to queue').click();
  await page.locator('.ds-tix-row').waitFor();
  assert(!page.url().includes('?t='));
  const search = page.locator('.ds-tix-search input');
  await search.fill('no-such-ticket');
  await page.getByText(/No tickets match/).waitFor();
  await search.fill('Taylor');
  await page.locator('.ds-tix-chip').filter({hasText:'Claimed'}).click();
  assert.equal(await page.locator('.ds-tix-row').count(), 0);
  await page.locator('.ds-tix-chip').filter({hasText:'All'}).click();
  await page.locator('.ds-tix-row').waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.ds-tix-row').getByText('View', { exact: true }).click();
  await reply.waitFor();
  const queue = await page.locator('.ds-tix-queue').boundingBox();
  assert(queue.x + queue.width <= (await page.locator('.ds-tix-detail').boundingBox()).x);
  await page.goto(home + '/protection');
  await page.locator('.ds-prot-page').waitFor();
  const panic = await page.request.get('/api/dashboard/protection?view=panic');
  const state = await panic.json();
  assert(panic.ok() && state.guildId === guild && state.live.panic && !state.spamGuard);
  await page.goto('/tickets/42#notes');
  await page.locator('#notes').waitFor();
  assert.equal((await page.request.get('/api/dashboard/summary?guildId=wrong')).status(), 409);
  assert.equal((await page.request.post('/portal/tickets/42/reply', {data: {content: 'Not mine'}})).status(), 404);
  await page.close();
}

async function member(browser) {
  const { page, calls } = await session(browser, 'member');
  await page.goto(home + '?tab=tickets');
  await page.getByText('My tickets').waitFor();
  assert.equal(await page.locator('.ds-support-ticket:visible').count(), 1);
  await page.getByText('Past tickets (12)').click();
  await page.getByText('Older ticket 5', { exact: true }).waitFor();
  assert.equal(await page.locator('.ds-support-ticket:visible').count(), 6);
  await page.getByText('Show more tickets').click();
  assert.equal(await page.locator('.ds-support-ticket:visible').count(), 11);
  assert(!calls.includes('/api/user/dashboard'));
  await page.getByText('Recent activity', {exact:true}).click();
  await page.getByText('Recent Ticket Activity', {exact:true}).waitFor();
  await page.locator('nav').getByText('Account').click();
  await page.locator('.account-header').waitFor();
  assert.equal(calls.filter(path => path === '/api/user/dashboard').length, 1);
  await page.goto('/portal');
  await page.locator('.ds-support-open').first().click();
  const reply = page.getByLabel('Reply to staff');
  await reply.waitFor();
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({width, height: 768});
    console.log('Member', width, 'px. Reply at', await fits(page, '.ds-compose textarea'), 'px.');
    await fits(page, '.ds-compose button');
  }
  await page.setViewportSize({width: 360, height: 640});
  await fits(page, '.ds-compose button');
  await page.setViewportSize(phone);
  assert.equal(await page.locator('.ds-bubble').count(), 20);
  await page.getByText('Show earlier messages (12)').click();
  assert.equal(await page.locator('.ds-bubble').count(), 32);
  await reply.fill('A test response');
  await page.route('**/portal/tickets/42/reply', route => route.fulfill({
    status: 503, json: {ok:false,error:'Temporary failure'},
  }), {times: 1});
  await page.getByText('Send', {exact:true}).click();
  await page.getByText('Temporary failure').waitFor();
  assert.equal(await reply.inputValue(), 'A test response');
  await page.getByText('Send', {exact:true}).click();
  await page.getByText('Reply sent.').waitFor();
  await page.getByText('A test response').waitFor({state:'attached'});
  await page.goto('/portal/tickets/50');
  await reply.fill('Please reopen');
  await page.getByText('Reopen & send').click();
  await page.getByText('Ticket reopened and reply sent.').waitFor();
  await page.goto('/portal/tickets/61');
  await page.getByText(/Replies are off/).waitFor();
  assert(!await reply.count());
  assert(!calls.some(path => /dashboard\/summary|staff\/|\/api\/tickets\//.test(path)), calls.join());
  assert.equal((await page.request.post('/portal/tickets/61/reply', {data:{content:'Deleted'}})).status(), 400);
  assert.equal((await page.request.post('/api/user/tickets/create', {data:{category_slug:'support'}})).status(), 409);
  assert.equal((await page.request.get('/api/dashboard/summary?guildId=' + guild)).status(), 403);
  assert.equal((await page.request.get('/api/tickets/42')).status(), 403);
  await page.context().addCookies([{name:'dank_selected_guild_id',value:'100000000000000002',url}]);
  assert.equal((await page.request.post('/portal/tickets/42/reply', {data:{content:'Wrong server'}})).status(), 404);
  await page.close();

  const fresh = await session(browser, 'new');
  await fresh.page.goto(home);
  await fresh.page.getByLabel('Describe the issue (optional)').fill('I need help');
  await fresh.page.getByText('Open ticket', {exact:true}).click();
  await fresh.page.getByText('New ticket', {exact:true}).waitFor();
  assert(fresh.calls.includes('/api/user/dashboard?view=tickets'));
  assert(!fresh.calls.includes('/api/user/dashboard'));
  await fresh.page.close();
}


async function closeLifecycle(browser) {
  const {page} = await session(browser, 'staff');
  await page.goto(home+'/tickets?t=42');
  await page.locator('.ds-ticket-nav').getByText('Actions').click();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  const reason = page.getByPlaceholder('Reason for closing');
  await reason.fill('fixture-unconfirmed');
  await page.getByRole('button',{name:'Confirm Close'}).click();
  await page.getByText('The bot could not confirm ticket closure.').waitFor({timeout:15000});
  await reason.fill('Resolved');
  await page.getByRole('button',{name:'Confirm Close'}).click();
  await page.getByText('Closing...',{exact:true}).waitFor();
  assert.equal(await page.getByText('The bot reported the ticket closed.').count(),0);
  await page.getByRole('button',{name:'Already Closed',exact:true}).waitFor({timeout:15000});
  await page.close();
  console.log('Ticket close lifecycle checks passed.');
}

async function main() {
  const server = spawn(process.execPath, ['--require', './tests/dashboard-services.cjs',
    'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', SUPABASE_URL: 'https://fixture.invalid',
      SUPABASE_SERVICE_ROLE: 'fixture', DISCORD_TOKEN: 'fixture', APP_URL: url },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Server startup timeout')), 20000);
      server.on('exit', () => { clearTimeout(timer); reject(Error('Run npm run build before testing')); });
      server.stdout.on('data', data => {
        if (data.toString().includes('Ready in')) { clearTimeout(timer); resolve(); }
      });
    });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
    await staff(browser);
    await member(browser);
    await closeLifecycle(browser);
    assert.deepEqual(errors, []);
    console.log('Dashboard browser checks passed.');
  } finally {
    await browser?.close();
    server.kill();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
