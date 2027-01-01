// Exercise real production-build API routes with synthetic services, no browser required.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {request} = require('playwright');
const port = 3195;
const url = 'http://127.0.0.1:' + port;
const guild = '100000000000000001';
async function createContext(role, guildId = guild) {
  return request.newContext({baseURL:url, extraHTTPHeaders:{
    Cookie: 'discord_access_token=fixture-'+role+'; dank_selected_guild_id='+guildId
  }});
}
async function main(){
  const server = spawn(process.execPath,['--require','./tests/dashboard-services.cjs','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
    env:{...process.env,NEXT_TELEMETRY_DISABLED:'1',SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE:'fixture',DISCORD_TOKEN:'fixture',APP_URL:url},
    stdio:['ignore','pipe','inherit']
  });
  try {
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Server startup timeout')),20000);
      server.on('exit',()=>{clearTimeout(timer);reject(Error('Run npm run build before testing'));});
      server.stdout.on('data',data=>{if(data.toString().includes('Ready in')){clearTimeout(timer);resolve();}});
    });
    const staff=await createContext('staff');
    const endpoint = '/api/tickets/42/close';
    const bad = await staff.post('/api/tickets/61/close', {data:{}});
    assert.equal(bad.status(), 409);
    assert.equal((await staff.post('/api/tickets/50/close', {data:{}})).status(), 409);
    assert.equal((await staff.post('/api/tickets/999/close', {data:{}})).status(), 404);
    const wrong = await createContext('staff', '100000000000000002');
    assert.equal((await wrong.post(endpoint, {data:{}})).status(), 403);
    await wrong.dispose();

    // The actual legacy endpoint and id endpoint must share one command even
    // when both are submitted before either sees the pending row.
    const queued = await Promise.all([
      staff.post(endpoint, {data:{reason:'fixture-fail',staffId:'fake'}}),
      staff.post('/api/tickets/close', {data:{channelId:'300000000000000042',reason:'fixture-fail',guildId:'wrong'}})
    ]);
    const payloads = await Promise.all(queued.map(r=>r.json()));
    assert(queued.every(r=>r.status()===202), JSON.stringify(payloads));
    assert.equal(payloads[0].command.id, payloads[1].command.id);
    assert.equal(payloads[0].command.guild_id,guild);
    assert.equal(payloads[0].command.requested_by,'200000000000000002');
    assert.equal((await staff.post('/api/tickets/close',{data:{channelId:'300000000000000999'}})).status(),404);
    const duplicate = await staff.post(endpoint,{data:{reason:'Repeat'}});
    assert.equal(duplicate.status(),202);
    assert.equal((await duplicate.json()).command.id,payloads[0].command.id);
    const commandUrl = '/api/bot-commands/'+payloads[0].command.id;
    const guest = await createContext('member');
    assert.equal((await guest.post(endpoint,{data:{}})).status(),403);
    assert.equal((await guest.get(commandUrl)).status(),403);
    await guest.dispose();
    assert.equal((await (await staff.get('/api/tickets/42')).json()).ticket.status,'open');
    let command;
    for(let i=0;i<3;i++) command=(await (await staff.get(commandUrl)).json()).command;
    assert.equal(command.status,'failed');
    assert.equal(command.error,'Discord denied closure');
    assert.equal((await (await staff.get('/api/tickets/42')).json()).ticket.status,'open');
    const retry = await staff.post(endpoint,{data:{reason:'Resolved'}});
    assert.equal(retry.status(),202);
    const newCommand=(await retry.json()).command;
    assert.notEqual(newCommand.id,payloads[0].command.id);
    assert.equal(newCommand.status,'pending');
    assert.equal((await (await staff.get('/api/tickets/42')).json()).ticket.status,'open');
    for(let i=0;i<3;i++) command=(await (await staff.get('/api/bot-commands/'+newCommand.id)).json()).command;
    assert.equal(command.status,'completed');
    assert.equal(command.result.closed,true);
    assert.equal((await (await staff.get('/api/tickets/42')).json()).ticket.status,'closed');
    await staff.dispose();
    console.log('Close API: staff/guild authorization, concurrent dedupe, failure, retry and confirmed closure passed.');
  } finally {server.kill();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
