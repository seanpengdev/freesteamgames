// Site access is accepted on hidden stdin. Output contains only operation results.
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
const reader = createInterface({input:stdin, terminal:false});
if (stdin.isTTY) console.log('Ready for maintenance JSON on hidden stdin.');
const line = await reader.question('');
reader.close();
const {token, origin, action, input} = JSON.parse(line);
const key = createHash('sha256').update('Dropweek maintenance v1\0'+token).digest('hex');
if (action === 'setup-proof') {
  stdout.write(key+'\n');
} else {
  if (!['status','refresh','approve'].includes(action)) throw Error('Invalid operation');
  if (new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('Invalid origin');
  const res = await fetch(origin+'/ops/'+action,{
    method:action === 'status' ? 'GET' : 'POST', redirect:'error',
    headers:{'OAI-Sites-Authorization':'Bearer '+token,'X-Dropweek-Key':key,'Content-Type':'application/json'},
    body:action==='status' ? undefined : JSON.stringify(input || {}),
    signal:AbortSignal.timeout(110000)
  });
  console.log(JSON.stringify({status:res.status,result:(await res.text()).slice(0,15000)}));
}
