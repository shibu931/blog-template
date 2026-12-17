/**
 * The first-party tracker (about 2 KB). No cookies, no storage beyond a per-tab session id,
 * no fingerprinting. It stays silent when the browser sends Do-Not-Track or Global Privacy
 * Control, and only reports page paths (never query strings except `utm_*` on arrival).
 */
const SCRIPT = `(()=>{
var n=navigator;if(n.doNotTrack==="1"||n.globalPrivacyControl||window.__noTrack)return;
var Q=[],ss=window.sessionStorage,sid;
function rid(){var a=new Uint8Array(12);crypto.getRandomValues(a);return Array.from(a,function(b){return b.toString(16).padStart(2,"0")}).join("")}
try{sid=ss.getItem("_sid");if(!sid){sid=rid();ss.setItem("_sid",sid)}}catch(e){sid=rid()}
function send(){if(!Q.length)return;var b=JSON.stringify({v:1,sid:sid,events:Q.splice(0,20)});
if(n.sendBeacon&&n.sendBeacon("/api/collect",new Blob([b],{type:"text/plain"})))return;
fetch("/api/collect",{method:"POST",body:b,keepalive:true,headers:{"content-type":"text/plain"}}).catch(function(){})}
var timer=0;function ev(type,x){var e={id:rid(),type:type,path:location.pathname};for(var k in x)e[k]=x[k];Q.push(e);if(Q.length>=20)send();else if(!timer)timer=setTimeout(function(){timer=0;send()},1500)}
var active=0,last=Date.now(),idle=0,depthSent={},maxDepth=0,done=false,article=null,start=0;
function mark(){idle=Date.now()}
["scroll","pointerdown","keydown","mousemove","touchstart"].forEach(function(t){addEventListener(t,mark,{passive:true})});
function tick(){var now=Date.now();if(document.visibilityState==="visible"&&now-idle<30000&&article)active+=now-last;last=now}
function flushEng(){tick();if(article&&active>0){ev("engagement",{activeMs:Math.min(active,120000)});start+=active;active=0}}
function scrolled(){if(!article)return;var r=article.getBoundingClientRect(),h=article.offsetHeight||1;
var p=Math.max(0,Math.min(100,Math.round((innerHeight-r.top)/h*100)));if(p>maxDepth)maxDepth=p;
[25,50,75,100].forEach(function(d){if(maxDepth>=(d===100?98:d)&&!depthSent[d]){depthSent[d]=1;ev("scroll_depth",{depth:d})}});
var need=Math.max(10000,0.4*(+article.getAttribute("data-reading-min")||1)*60000);
if(!done&&maxDepth>=90&&start+active>=need){done=true;ev("article_complete",{})}}
function utm(){var p=new URLSearchParams(location.search),u={},any=0;["source","medium","campaign","term","content"].forEach(function(k){var v=p.get("utm_"+k);if(v){u[k]=v.slice(0,100);any=1}});return any?u:undefined}
function view(first){flushEng();send();article=document.querySelector("article[data-reading-min]");active=0;start=0;depthSent={};maxDepth=0;done=false;last=Date.now();idle=Date.now();
var x={};if(first){try{var h=document.referrer?new URL(document.referrer).hostname:"";if(h)x.ref=h}catch(e){}var u=utm();if(u)x.utm=u}
ev("page_view",x);var q=new URLSearchParams(location.search).get("q");if(location.pathname==="/search"&&q)ev("search",{query:q});setTimeout(scrolled,300)}
["pushState","replaceState"].forEach(function(m){var o=history[m];history[m]=function(){var before=location.pathname+location.search;var r=o.apply(this,arguments);if(location.pathname+location.search!==before)setTimeout(function(){view(false)},50);return r}});
addEventListener("popstate",function(){setTimeout(function(){view(false)},50)});
addEventListener("scroll",scrolled,{passive:true});
document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;
if(a.hasAttribute("data-share")){ev("share",{network:a.getAttribute("data-share")});return}
try{var u=new URL(a.href,location.href);if(u.origin===location.origin){if(u.pathname!==location.pathname)ev("internal_click",{target:u.pathname})}else if(/^https?:$/.test(u.protocol))ev("external_click",{target:u.hostname})}catch(x){}},true);
document.addEventListener("click",function(e){var b=e.target&&e.target.closest&&e.target.closest("button[data-share]");if(b)ev("share",{network:b.getAttribute("data-share")})},true);
setInterval(function(){flushEng();send()},10000);
addEventListener("pagehide",function(){flushEng();send()});
document.addEventListener("visibilitychange",function(){if(document.visibilityState==="hidden"){flushEng();send()}});
view(true)})();`;

export function GET() {
  return new Response(SCRIPT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
