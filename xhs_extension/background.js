// background.js - MV3 service worker
// Uses chrome.scripting.executeScript to inject feed_injector into page main world (bypasses CSP)

const WS_URL = 'ws://127.0.0.1:8765';
let ws = null;
let wsReady = false;
let pending = [];

function log() { console.log('[XHS BG]', ...arguments); }

function connectWS() {
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    wsReady = true;
    log('WS connected');
    while (pending.length) ws.send(pending.shift());
  };
  ws.onclose = () => { wsReady = false; log('WS closed, retry in 3s'); setTimeout(connectWS, 3000); };
  ws.onerror = (e) => { wsReady = false; log('WS error', e); };
  ws.onmessage = async (event) => {
    try {
      const cmd = JSON.parse(event.data);
      if (cmd && cmd.action === 'OPEN_NOTE' && cmd.url) {
        await openUrl(cmd.url);
      }
    } catch (e) {}
  };
}

function send(obj) {
  const msg = JSON.stringify(obj);
  if (wsReady && ws && ws.readyState === 1) ws.send(msg);
  else pending.push(msg);
}

connectWS();

// ---- Full feed injector code ----
const INJECTOR_CODE = "(function(){window.__xhs_injector_alive=true;var seen=new Set();var lastLen=0;function log(){console.log('[XHS injector]',Array.prototype.slice.call(arguments));}function send(obj){window.postMessage({__xhs_bridge:true,payload:obj},'*');}function getFeedsArray(){var feeds=window.__INITIAL_STATE__&&window.__INITIAL_STATE__.feed?window.__INITIAL_STATE__.feed.feeds:null;if(!feeds)return[];if(Array.isArray(feeds))return feeds;if(feeds.value&&Array.isArray(feeds.value))return feeds.value;if(feeds._value&&Array.isArray(feeds._value))return feeds._value;if(feeds._rawValue&&Array.isArray(feeds._rawValue))return feeds._rawValue;try{var keys=Object.keys(feeds);for(var i=0;i<keys.length;i++){var v=feeds[keys[i]];if(Array.isArray(v))return v;if(v&&Array.isArray(v._rawValue))return v._rawValue;if(v&&Array.isArray(v.value))return v.value;}}catch(e){}return[];}function getItemId(it){return it&&(it.id||(it.note_card&&it.note_card.id)||(it.noteCard&&it.noteCard.id)||(it.note&&it.note.id))||null;}function tick(){var items=getFeedsArray();var len=items.length;if(len!==lastLen){log('feeds len:',len,'| seen:',seen.size);lastLen=len;}if(!items||items.length===0)return;var newOnes=[];for(var i=0;i<items.length;i++){var it=items[i];var id=getItemId(it);if(!id||seen.has(id))continue;seen.add(id);newOnes.push(it);}if(newOnes.length>0){log('new items:',newOnes.length);send({type:'FEED_ITEMS',items:newOnes,pageUrl:location.href,ts:Date.now(),source:'__INITIAL_STATE__'});}}setTimeout(function(){tick();setInterval(tick,2000);},3000);try{(function(){var origFetch=window.fetch;window.fetch=function(){var args=Array.prototype.slice.call(arguments);return origFetch.apply(this,args).then(function(resp){try{var url=typeof args[0]==='string'?args[0]:(args[0]&&args[0].url)||'';if(url.indexOf('/api/sns/web/v1/homefeed')!==-1||url.indexOf('/api/sns/web/v1/search/')!==-1){resp.clone().json().then(function(data){if(data&&data.code===0){var items=data.data&&data.data.items?data.data.items:[];var newOnes=[];for(var i=0;i<items.length;i++){var id=getItemId(items[i]);if(!id||seen.has(id))continue;seen.add(id);newOnes.push(items[i]);}if(newOnes.length){log('fetch hook new items:',newOnes.length);send({type:'FEED_ITEMS',items:newOnes,pageUrl:location.href,ts:Date.now(),source:'fetch_hook'});}}}).catch(function(){});}}catch(e){}return resp;});};}())}catch(e){}})();";

// Inject into all existing tabs matching xhs
async function injectAll() {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://www.xiaohongshu.com/*' });
    for (const tab of tabs) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: (code) => { try { eval(code); } catch (e) { console.error('[XHS]', e); } },
          args: [INJECTOR_CODE]
        });
        log('injected into tab', tab.id);
      } catch (e) {
        log('inject failed tab', tab.id, e.message);
      }
    }
  } catch (e) {
    log('query tabs error', e.message);
  }
}

// Listen for new tabs
chrome.tabs.onCreated.addListener(async (tab) => {
  if (!tab.url || !tab.url.includes('xiaohongshu.com')) return;
  await new Promise(r => setTimeout(r, 2000));
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: (code) => { try { eval(code); } catch (e) { console.error('[XHS]', e); } },
      args: [INJECTOR_CODE]
    });
    log('injected into new tab', tab.id);
  } catch (e) {
    log('inject new tab failed', e.message);
  }
});

// Initial inject on startup
chrome.runtime.onInstalled.addListener(() => {
  injectAll();
});
setTimeout(injectAll, 1000);

// ---- Relay messages from content scripts ----
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'NOTE_CONTENT') {
    send({ type: 'NOTE_CONTENT', ...msg });
    log('forward NOTE_CONTENT', msg.noteId, (msg.desc || '').length);
  } else if (msg.type === 'FEED_ITEMS') {
    send({ type: 'FEED_ITEMS', items: msg.items || [], pageUrl: msg.pageUrl || '', ts: msg.ts || Date.now() });
    log('forward FEED_ITEMS', (msg.items || []).length);
  }
});

// ---- Open hot note ----
async function openUrl(url) {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tabs && tabs[0] && tabs[0].id) {
    await chrome.tabs.update(tabs[0].id, { url });
    return;
  }
  await chrome.tabs.create({ url });
}
