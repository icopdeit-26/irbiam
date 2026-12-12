import {assess,plan,loss} from './engine.mjs';
import {model,input} from '../fixtures/example.mjs';
console.log(JSON.stringify({assessment:assess(input,model),plan:plan([{id:'DEMO-1',mandatory:true,due:true,category:3,priority:50,hours:100}],80),loss:loss({gross:100n,recovery:10n,booked:99n})},(_,v)=>typeof v==='bigint'?v.toString():v,2));
