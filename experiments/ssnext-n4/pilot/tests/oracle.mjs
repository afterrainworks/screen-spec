import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
export const cases=JSON.parse(readFileSync('tests/oracle.json','utf8'));
export function failures(fn,suite=cases){
  return suite.filter(({x,rev,want,body})=>{
    const got=fn(x,rev);
    if (!got || !['SUBMIT','APPROVE','RETRY','DENY','HOLD','CONFLICT','DONE','INVALID'].includes(got.code))return true;
    if(want==='REJECT')return ['SUBMIT','APPROVE','RETRY'].includes(got.code);
    return want!==got.code || (want==='SUBMIT'&&!isDeepStrictEqual(body,got.body));
  }).map(x=>x.id);
}
