import http from "node:http";
import { createHash } from "node:crypto";
import { parseTradingViewAlert, AlertFormatError } from "./parser.js";
const PORT=Number(process.env.PORT||10000),BOT_TOKEN=process.env.TELEGRAM_BOT_TOKEN,CHAT_ID=process.env.TELEGRAM_CHAT_ID;
const MAX_PENDING=Number(process.env.MAX_PENDING_MESSAGES||10000),DEDUPE_TTL_MS=7*24*60*60*1000,MAX_DEDUPE_ITEMS=50000;
const TELEGRAM_CONFIGURED=Boolean(BOT_TOKEN&&CHAT_ID),pending=[],seen=new Map();
let processing=false,lastDeliveryAt=null,lastDeliveryError=null;
function log(level,event,fields={}){console.log(JSON.stringify({time:new Date().toISOString(),level,event,...fields}));}
function pruneSeen(now=Date.now()){for(const [id,timestamp] of seen){if(now-timestamp>DEDUPE_TTL_MS)seen.delete(id);else break;}while(seen.size>MAX_DEDUPE_ITEMS){const oldest=seen.keys().next().value;if(oldest===undefined)break;seen.delete(oldest);}}
async function sendTelegram(message,eventId){
 const url=`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
 const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:CHAT_ID,text:message,disable_web_page_preview:true}),signal:AbortSignal.timeout(15000)});
 const result=await response.json().catch(()=>null);
 if(response.ok&&result?.ok===true){lastDeliveryAt=new Date().toISOString();lastDeliveryError=null;log("info","telegram.delivered",{eventId,telegramMessageId:result.result?.message_id});return;}
 const description=result?.description||`Telegram HTTP ${response.status}`,retryAfterSeconds=result?.parameters?.retry_after;
 if(response.status===429&&Number.isFinite(retryAfterSeconds)){const error=new Error(description);error.retryAfterMs=Math.max(1000,retryAfterSeconds*1000);throw error;}
 if([400,401,403].includes(response.status)){const error=new Error(`Telegram rejected the message permanently (${response.status}): ${description}`);error.permanent=true;throw error;}
 throw new Error(`Telegram send failed (${response.status}): ${description}`);
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function drainQueue(){
 if(processing)return;processing=true;
 try{while(pending.length>0){const item=pending[0];let attempt=0;while(true){try{await sendTelegram(item.message,item.eventId);pending.shift();break;}catch(error){lastDeliveryError=error.message;if(error.permanent){log("error","telegram.permanent_rejection",{eventId:item.eventId,error:error.message});pending.shift();break;}attempt+=1;const delay=Number.isFinite(error.retryAfterMs)?error.retryAfterMs:Math.min(30000,250*(2**Math.min(attempt-1,7)));log("warn","telegram.retry",{eventId:item.eventId,attempt,retryInMs:delay,error:error.message});await sleep(delay);}}}}
 finally{processing=false;if(pending.length>0)void drainQueue();}
}
function reply(res,status,payload){const body=JSON.stringify(payload);res.writeHead(status,{"content-type":"application/json; charset=utf-8","content-length":Buffer.byteLength(body),"cache-control":"no-store"});res.end(body);}
async function readBody(req){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>16384)throw new AlertFormatError("Alert body exceeds 16 KB.");chunks.push(chunk);}const raw=Buffer.concat(chunks).toString("utf8");if(req.headers["content-type"]?.includes("application/json")){try{return JSON.parse(raw);}catch{throw new AlertFormatError("Invalid JSON request body.");}}return raw;}
const server=http.createServer(async(req,res)=>{
 if(req.method==="GET"&&(req.url==="/health"||req.url==="/healthz"))return reply(res,200,{ok:true,configured:TELEGRAM_CONFIGURED,setupRequired:!TELEGRAM_CONFIGURED,queue:{pending:pending.length,active:processing,maxPending:MAX_PENDING},dedupeEntries:seen.size,lastDeliveryAt,lastDeliveryError,storage:"in-memory; pending messages and dedupe history reset on restart/deploy"});
 if(req.method!=="POST"||req.url!=="/webhook")return reply(res,404,{ok:false,error:"not_found"});
 if(!TELEGRAM_CONFIGURED)return reply(res,503,{ok:false,error:"telegram_configuration_missing",required:["TELEGRAM_BOT_TOKEN","TELEGRAM_CHAT_ID"]});
 try{const alert=parseTradingViewAlert(await readBody(req)),eventId=createHash("sha256").update(alert.eventKey).digest("hex");pruneSeen();
  if(seen.has(eventId))return reply(res,202,{ok:true,queued:false,duplicate:true,eventId});
  if(pending.length>=MAX_PENDING)return reply(res,503,{ok:false,error:"queue_full_retry_same_alert"});
  seen.set(eventId,Date.now());pending.push({eventId,message:alert.message,type:alert.type,side:alert.side,symbol:alert.symbol});void drainQueue();
  return reply(res,202,{ok:true,queued:true,duplicate:false,eventId});
 }catch(error){if(error instanceof AlertFormatError){log("warn","webhook.rejected",{error:error.message});return reply(res,400,{ok:false,error:error.message});}log("error","webhook.internal_error",{error:error.message});return reply(res,500,{ok:false,error:"internal_error"});}
});
server.listen(PORT,"0.0.0.0",()=>log("info","http.listening",{port:PORT}));
async function shutdown(signal){log("warn","shutdown.started",{signal,pendingMessages:pending.length});server.close();process.exit(0);}
process.once("SIGTERM",()=>void shutdown("SIGTERM"));process.once("SIGINT",()=>void shutdown("SIGINT"));
