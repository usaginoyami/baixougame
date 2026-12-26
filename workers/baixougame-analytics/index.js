"use strict";
const ZONE_ID = "54d52520bceba2b6ce478a32e14acfa3";
const ACCESS_TEAM = "gentle-hall-9e75.cloudflareaccess.com";
const ACCESS_AUD = "1ec62a72fe321195e2376bcfb6451f62916db950ad6e28266f85c0328bb64d81";
const encoder = new TextEncoder();
let jwksCache = null;
let jwksExpires = 0;
function json(data,status){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}
function base64url(value){const normalized=value.replace(/-/g,"+").replace(/_/g,"/");const binary=atob(normalized+"=".repeat((4-normalized.length%4)%4));return Uint8Array.from(binary,c=>c.charCodeAt(0));}
function decodePart(value){return JSON.parse(new TextDecoder().decode(base64url(value)));}
function cookieValue(request,name){for(const part of (request.headers.get("Cookie")||"").split(";")){const index=part.indexOf("=");if(index>0&&part.slice(0,index).trim()===name)return part.slice(index+1).trim();}return "";}
async function getJwks(){if(jwksCache&&Date.now()<jwksExpires)return jwksCache;const response=await fetch("https://"+ACCESS_TEAM+"/cdn-cgi/access/certs",{cf:{cacheTtl:300}});if(!response.ok)throw new Error("Não foi possível validar a sessão do Cloudflare Access.");const data=await response.json();jwksCache=Array.isArray(data.keys)?data.keys:[];jwksExpires=Date.now()+300000;return jwksCache;}
async function verifyAccess(request){const token=request.headers.get("Cf-Access-Jwt-Assertion")||cookieValue(request,"CF_Authorization");if(!token)return false;const parts=token.split(".");if(parts.length!==3)return false;const header=decodePart(parts[0]),claims=decodePart(parts[1]);if(header.alg!=="RS256"||typeof header.kid!=="string")return false;const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud],now=Math.floor(Date.now()/1000);if(claims.iss!=="https://"+ACCESS_TEAM||!aud.includes(ACCESS_AUD)||!Number.isFinite(claims.exp)||claims.exp<=now||(claims.nbf&&claims.nbf>now+60))return false;const jwk=(await getJwks()).find(k=>k.kid===header.kid);if(!jwk)return false;const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);return crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,base64url(parts[2]),encoder.encode(parts[0]+"."+parts[1]));}
function addDays(date,amount){const value=new Date(date+"T00:00:00Z");value.setUTCDate(value.getUTCDate()+amount);return value.toISOString().slice(0,10);}
async function analytics(env,range){
 const days=({"7d":7,"30d":30,"90d":90})[range]||30,today=new Date().toISOString().slice(0,10);
 const fromDate=addDays(today,-(days-1)),beforeDate=addDays(fromDate,-1),previousFrom=addDays(fromDate,-days),previousBefore=addDays(previousFrom,-1),untilDate=addDays(today,1);
 const fromTime=fromDate+"T00:00:00Z",untilTime=untilDate+"T00:00:00Z";
 const query="query { viewer { zones(filter: {zoneTag: "+JSON.stringify(ZONE_ID)+"}) {"+
 " daily: httpRequests1dGroups(limit: 100,filter:{date_gt:"+JSON.stringify(beforeDate)+",date_lt:"+JSON.stringify(untilDate)+"},orderBy:[date_ASC]){dimensions{date} sum{requests pageViews bytes} uniq{uniques}}"+
 " previousDaily: httpRequests1dGroups(limit:100,filter:{date_gt:"+JSON.stringify(previousBefore)+",date_lt:"+JSON.stringify(fromDate)+"},orderBy:[date_ASC]){dimensions{date} sum{requests pageViews bytes} uniq{uniques}}"+
 " pages: httpRequestsAdaptiveGroups(limit:100,filter:{datetime_geq:"+JSON.stringify(fromTime)+",datetime_lt:"+JSON.stringify(untilTime)+"},orderBy:[count_DESC]){dimensions{clientRequestPath} count}"+
 " countries: httpRequestsAdaptiveGroups(limit:10,filter:{datetime_geq:"+JSON.stringify(fromTime)+",datetime_lt:"+JSON.stringify(untilTime)+"},orderBy:[count_DESC]){dimensions{clientCountryName} count}"+
 " browsers: httpRequestsAdaptiveGroups(limit:50,filter:{datetime_geq:"+JSON.stringify(fromTime)+",datetime_lt:"+JSON.stringify(untilTime)+"},orderBy:[count_DESC]){dimensions{userAgentBrowser} count}"+
 " } } }";
 const response=await fetch("https://api.cloudflare.com/client/v4/graphql",{method:"POST",headers:{"Authorization":"Bearer "+env.CF_ANALYTICS_TOKEN,"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({query})});
 if(!response.ok)throw new Error("A consulta de analytics da Cloudflare falhou.");
 const payload=await response.json();if(Array.isArray(payload.errors)&&payload.errors.length)throw new Error("A Cloudflare recusou a consulta. Confira a permissão Analytics Read do token.");
 const zone=payload&&payload.data&&payload.data.viewer&&Array.isArray(payload.data.viewer.zones)?payload.data.viewer.zones[0]:null;
 if(!zone)throw new Error("A Cloudflare não retornou dados para a zona do site.");
 const mapDaily=rows=>(rows||[]).map(r=>({date:r.dimensions.date,visitors:Number(r.uniq&&r.uniq.uniques)||0,pageViews:Number(r.sum&&r.sum.pageViews)||0,requests:Number(r.sum&&r.sum.requests)||0,bytes:Number(r.sum&&r.sum.bytes)||0}));
 const mapRows=(rows,key)=>(rows||[]).map(r=>({name:r.dimensions&&r.dimensions[key]?r.dimensions[key]:"Não identificado",count:Number(r.count)||0}));
 return {range,timezone:"UTC",generatedAt:new Date().toISOString(),period:{from:fromDate,to:today,previousFrom,previousTo:addDays(fromDate,-1)},daily:mapDaily(zone.daily),previousDaily:mapDaily(zone.previousDaily),pages:mapRows(zone.pages,"clientRequestPath"),countries:mapRows(zone.countries,"clientCountryName"),browsers:mapRows(zone.browsers,"userAgentBrowser")};
}
export default {async fetch(request,env){const url=new URL(request.url);if(url.pathname!=="/admin/analytics-api")return json({error:"Rota não encontrada."},404);if(request.method!=="GET")return json({error:"Método não permitido."},405);try{if(!(await verifyAccess(request)))return json({error:"Acesso não autorizado."},401);}catch{return json({error:"Não foi possível validar sua sessão. Entre novamente pelo Cloudflare Access."},401);}if(!env.CF_ANALYTICS_TOKEN)return json({error:"O segredo CF_ANALYTICS_TOKEN não está configurado no Worker."},503);try{const range=url.searchParams.get("range")||"30d";if(!["7d","30d","90d"].includes(range))return json({error:"Período inválido."},400);return json(await analytics(env,range),200);}catch(error){return json({error:error&&error.message?error.message:"Falha ao consultar analytics."},502);}}};
