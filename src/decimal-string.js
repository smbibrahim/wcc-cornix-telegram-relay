// Exact base-10 arithmetic for prices and multipliers. No IEEE-754 rounding.
function parseDecimal(value) {
  const input = String(value).trim();
  const match = input.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error(`Invalid decimal value: ${input}`);
  const fraction = match[3] ?? "";
  const sign = match[1] === "-" ? -1n : 1n;
  return normalize({ coefficient: sign * BigInt(match[2] + fraction), scale: fraction.length });
}
function normalize(value) {
  let { coefficient, scale } = value;
  while (scale > 0 && coefficient % 10n === 0n) { coefficient /= 10n; scale -= 1; }
  return { coefficient, scale };
}
function align(a, b) {
  const scale = Math.max(a.scale, b.scale);
  return { left: a.coefficient * 10n ** BigInt(scale-a.scale), right: b.coefficient * 10n ** BigInt(scale-b.scale), scale };
}
function addDecimal(a,b) { const x=align(parseDecimal(a),parseDecimal(b)); return formatDecimal(normalize({coefficient:x.left+x.right,scale:x.scale})); }
function subtractDecimal(a,b) { const x=align(parseDecimal(a),parseDecimal(b)); return formatDecimal(normalize({coefficient:x.left-x.right,scale:x.scale})); }
function multiplyDecimal(a,b) { const x=parseDecimal(a), y=parseDecimal(b); return formatDecimal(normalize({coefficient:x.coefficient*y.coefficient,scale:x.scale+y.scale})); }
function divideBy100(value) { const x=parseDecimal(value); return formatDecimal(normalize({coefficient:x.coefficient,scale:x.scale+2})); }
function formatDecimal(value) {
  const normalized=normalize(value), negative=normalized.coefficient<0n;
  let digits=(negative?-normalized.coefficient:normalized.coefficient).toString();
  if(normalized.scale>0){digits=digits.padStart(normalized.scale+1,"0");const splitAt=digits.length-normalized.scale;digits=`${digits.slice(0,splitAt)}.${digits.slice(splitAt)}`;}
  return `${negative?"-":""}${digits}`;
}
export function multiplyPriceByMultiplier(price,multiplier){return multiplyDecimal(price,multiplier);}
export function calculateTargets(entry,side,takeProfitPct,stopPct){
  const tpFraction=divideBy100(takeProfitPct), slFraction=divideBy100(stopPct), one="1";
  const tpFactor=side==="LONG"?addDecimal(one,tpFraction):subtractDecimal(one,tpFraction);
  const slFactor=side==="LONG"?subtractDecimal(one,slFraction):addDecimal(one,slFraction);
  return {takeProfit:multiplyDecimal(entry,tpFactor),stopLoss:multiplyDecimal(entry,slFactor)};
}
