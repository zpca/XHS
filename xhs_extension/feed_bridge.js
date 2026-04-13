// feed_bridge.js - lightweight content script on homepage
// Listens to postMessage from injector (main world) and forwards to background.js

window.addEventListener('message', function(event) {
  if (event.source !== window) return;
  if (!event.data || event.data.__xhs_bridge !== true) return;
  chrome.runtime.sendMessage(event.data.payload);
});
