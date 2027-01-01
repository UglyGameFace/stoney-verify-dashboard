// Local Next production-server fixture. No real Discord or database credentials.
const originalFetch = globalThis.fetch;
const guild = { id: '100000000000000001', name: 'Test Lobby', owner: true, permissions: '32' };
const member = '200000000000000001';
const staff = '200000000000000002';
const date = new Date(Date.now() - 13560000).toISOString();
const category = {id:'1', name:'General support', slug:'support', intake_type:'general'};
const ticket = {
  id:'42', guild_id:guild.id, user_id:member, username:'Taylor', title:'Help with my account',
  status:'open', category:'support', created_at:date, updated_at:date, priority:'medium',
  initial_message:'I need help with my account.'
};
const tickets = [ticket, ...Array.from({length:12}, (_,i)=>({
  ...ticket, id:String(50+i), title:'Older ticket '+(i+1), status:i===11?'deleted':'closed'
}))];
const commands = [];
const ticketChannel = '300000000000000042';
let closePolls = 0;
const messages = Array.from({length:32},(_,i)=>({
  id:String(i+1), ticket_id:'42', author_name:'Taylor', author_id:member, message_type:'user',
  created_at:new Date(Date.now() - (60-i)*60000).toISOString(), content:'Message number '+(i+1)
}));
globalThis.fetch = async (input, init={})=>{
  const url = new URL(input.url || input);
  const headers = new Headers(init.headers || input.headers);
  const method = init.method || input.method || 'GET';
  if (url.hostname==='127.0.0.1' || url.hostname==='localhost') return originalFetch(input,init);
  const path = url.pathname;
  const auth = headers.get('authorization');
  const memberMode = auth === 'Bearer fixture-member' || auth === 'Bearer fixture-new';
  const id = auth === 'Bearer fixture-new' ? '200000000000000003' : memberMode ? member : staff;
  const json = (data, status=200, headers={})=> Response.json(data,{status,headers});
  if (url.hostname==='discord.com'){
    if (path.endsWith('/users/@me')) return json({id, username:memberMode?'Taylor':'Alex'});
    if (path.endsWith('/users/@me/guilds')) return json(memberMode ? [{...guild,owner:false,permissions:'0'}] : [guild]);
    if (path.includes('/members/')) return json({roles:[]});
    if (path.endsWith(guild.id)) return json(guild);
    return json([]);
  }
  if (url.hostname!=='fixture.invalid') throw new Error('Unexpected external request');
  const table = path.split('/').pop();
  const q = url.searchParams;
  const eq = field=>q.get(field)?.replace(/^eq\./,'');
  const rows = {
    tickets, bot_commands:commands, ticket_categories:[category], ticket_messages:messages,
    guild_configs:[{guild_id:guild.id, setup_completed:true, antinuke_enabled:true}],
    guild_members:[{user_id:member, display_name:'Taylor'}, {user_id:staff, display_name:'Alex'}]
  };
  if (method==='HEAD') return new Response(null,{headers:{'Content-Range':'*/'+(table==='guild_members'?904:table==='tickets'?1:0)}});
  if(method==='POST'){
    const body = JSON.parse(init.body || await input.clone().text());
    if (table==='ticket_messages') return json({id:'99', ...body, created_at:new Date().toISOString()});
    if (table==='bot_commands') {
      if (body.action === 'close_ticket') {
        if (commands.some(command => command.id === body.id)) return json({code:'23505',message:'duplicate primary key'},409);
        if (body.guild_id !== guild.id || body.requested_by !== staff || body.payload.staff_id !== staff || body.payload.channel_id !== ticketChannel) {
          throw new Error('Close action did not use authenticated ticket and staff');
        }
        const cmd = {...body, status:'pending', result:{}, error:null, created_at:new Date().toISOString()};
        commands.push(cmd);
        closePolls = 0;
        return json(cmd);
      }
      if (body.action === 'create_ticket' && body.requested_by === '200000000000000003') {
        tickets.push({...ticket, id:'99', user_id:body.requested_by, title:'New ticket'});
      }
      return json({id:'123', status:'completed', ...body});
    }
    return json({});
  }
  if(method==='PATCH') {
    if (table === 'tickets' && JSON.parse(init.body || await input.clone().text()).status === 'closed') {
      throw new Error('Dashboard attempted to close the database record directly');
    }
    return json({});
  }
  let found = rows[table] || [];
  for (const field of ['guild_id','user_id','ticket_id','id','action']) {
    if(q.get(field)?.startsWith('eq.')) found = found.filter(row=>!(field in row)||row[field]===eq(field));
  }
  if (table === 'tickets' && q.get('select') === 'id,guild_id,status,channel_id,discord_thread_id') {
    found = found.map(row => ({...row, channel_id:row.id==='42'?ticketChannel:null}));
    if(q.get('or')) found = found.filter(row => row.channel_id && q.get('or').includes(row.channel_id));
  }
  if (table === 'bot_commands') {
    if(q.get('payload')?.startsWith('cs.')) {
      const payload = JSON.parse(q.get('payload').slice(3));
      found = found.filter(row=>row.payload.channel_id===payload.channel_id);
    }
    if(q.get('order')) found = [...found].reverse();
    // Simulate a delayed bot acknowledgement, never a dashboard update.
    if (q.get('id')?.startsWith('eq.') && found[0]?.status === 'pending') {
      const cmd = found[0];
      closePolls++;
      if(closePolls >= 3){
        if(cmd.payload.reason === 'fixture-fail') {
          cmd.status='failed'; cmd.error='Discord denied closure';
        } else if(cmd.payload.reason === 'fixture-unconfirmed') {
          cmd.status='completed'; cmd.result={closed:false};
        } else {
          cmd.status='completed'; cmd.result={closed:true, channel_id:ticketChannel};
          ticket.status='closed';
        }
      }
    }
  }
  if(q.get('status')?.startsWith('in.')) found = found.filter(row=>q.get('status').includes(row.status));
  if(q.get('limit')) found = found.slice(0,Number(q.get('limit')));
  if(headers.get('accept')?.includes('vnd.pgrst.object')) return found.length ? json(found[0]) : json({message:'Not found'},406);
  return json(found,200,{'Content-Range':'0-'+found.length+'/'+found.length});
};
