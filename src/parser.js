import { calculateTargets, multiplyPriceByMultiplier } from "./decimal-string.js";
export class AlertFormatError extends Error { constructor(message){super(message);this.name="AlertFormatError";this.statusCode=400;} }
function decodeTemplate(value){return value.replaceAll("~","\n");}
function requiredDecimal(value,field){const input=String(value??"").trim();if(!/^[+-]?\d+(?:\.\d+)?$/.test(input))throw new AlertFormatError(`Missing or invalid ${field} in the TradingView alert payload.`);return input;}
function requiredText(value,field){const input=String(value??"").trim();if(!input||input.includes("{{")||input.includes("}}"))throw new AlertFormatError(`Missing or unsubstituted ${field} in the TradingView alert payload.`);return input;}
function normalizeInput(input){
 if(input&&typeof input==="object"&&!Array.isArray(input))return {rawMessage:input.message??input.text??input.alert_message,fillPrice:input.price??input.fill_price,eventTime:input.time??input.timenow,orderId:input.order_id??input.orderId,ticker:input.ticker??input.symbol};
 const raw=String(input??"").trim();
 if(raw.startsWith("{")){try{const parsed=JSON.parse(raw);if(parsed&&typeof parsed==="object"&&("message" in parsed||"alert_message" in parsed))return normalizeInput(parsed);}catch{throw new AlertFormatError("Invalid JSON request body.");}}
 return {rawMessage:raw};
}
function extractEventMetadata(parts,metaIndex,envelope){
 if(metaIndex>=0)return {fillPrice:requiredDecimal(parts[metaIndex+1],"actual order fill price"),eventTime:requiredText(parts[metaIndex+2],"event time"),orderId:requiredText(parts[metaIndex+3],"order ID")};
 return {fillPrice:requiredDecimal(envelope.fillPrice,"actual order fill price"),eventTime:requiredText(envelope.eventTime,"event time"),orderId:requiredText(envelope.orderId,"order ID")};
}
export function parseTradingViewAlert(input){
 const envelope=normalizeInput(input),raw=String(envelope.rawMessage??"").trim();
 if(!raw||raw.length>16000)throw new AlertFormatError("Alert message is empty or exceeds 16 KB.");
 const parts=raw.split("|"),metaIndex=parts.indexOf("@WCC_META"),prefix=parts[0],meta=extractEventMetadata(parts,metaIndex,envelope);
 const eventKey=`${prefix}|${envelope.ticker??""}|${meta.orderId}|${meta.eventTime}|${meta.fillPrice}`;
 if(prefix==="WCC_CLOSE_LONG"||prefix==="WCC_CLOSE_SHORT"){
  const end=metaIndex>=0?metaIndex:parts.length,template=decodeTemplate(parts.slice(1,end).join("|")).trim();
  if(!template.startsWith("/close "))throw new AlertFormatError("Exit format must begin with /close and contain the pair symbol.");
  return {type:"EXIT",side:prefix==="WCC_CLOSE_LONG"?"LONG":"SHORT",message:template,eventKey,symbol:template.slice(7).trim()};
 }
 if(prefix!=="WCC_LONG"&&prefix!=="WCC_SHORT")throw new AlertFormatError(`Unsupported WCC alert type: ${prefix}`);
 const takeProfitPct=requiredDecimal(parts[1],"external TP percentage"),stopPct=requiredDecimal(parts[2],"external SL percentage"),leverage=requiredDecimal(parts[3],"leverage"),margin=String(parts[4]??"").trim(),entryOffset=requiredDecimal(parts[5],"entry-price multiplier"),templateEnd=metaIndex>=0?metaIndex:parts.length,template=decodeTemplate(parts.slice(6,templateEnd).join("|")).trim();
 if(!Number.isInteger(Number(leverage))||Number(leverage)<1||Number(leverage)>125)throw new AlertFormatError("Leverage must be an integer from 1 to 125.");
 if(margin!=="Isolated"&&margin!=="Cross")throw new AlertFormatError("Margin mode must be Isolated or Cross.");
 if(!template.includes("#")||!template.includes("/"))throw new AlertFormatError("The entry format must include the resolved pair tag, for example #BTC/USDT.");
 const side=prefix==="WCC_LONG"?"LONG":"SHORT",entry=multiplyPriceByMultiplier(meta.fillPrice,entryOffset),targets=calculateTargets(entry,side,takeProfitPct,stopPct);
 const replacements={"{margin}":margin,"{leverage}":leverage,"{entry}":entry,"{tp}":targets.takeProfit,"{sl}":targets.stopLoss};
 let message=template;for(const [placeholder,value] of Object.entries(replacements))message=message.replaceAll(placeholder,value);
 if(/\{(?:margin|leverage|entry|tp|sl)\}/.test(message)||message.includes("{{SYMBOL}}"))throw new AlertFormatError("The message still contains an unresolved template placeholder.");
 return {type:"ENTRY",side,message,eventKey,symbol:message.split("\n",1)[0].replace(/^#/,"")};
}
