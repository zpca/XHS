(function() {
  var MAX_TRIES = 80;
  var INTERVAL = 1000;
  var tries = 0;

  function extract() {
    tries++;

    var selectors = [
      '#detail-desc',
      '#detail-desc .note-text',
      '.note-content .note-text',
      '.note-content',
      '[class*="noteText"]',
      '[class*="note-text"]',
      '[class*="desc"]'
    ];
    for (var i = 0; i < selectors.length; i++) {
      var sel = selectors[i];
      var el = document.querySelector(sel);
      var t = el && el.innerText && el.innerText.trim() || '';
      if (t.length > 20) return { desc: t, source: 'DOM:' + sel };
    }

    try {
      var m = window.__INITIAL_STATE__ && window.__INITIAL_STATE__.note ? window.__INITIAL_STATE__.note.noteDetailMap : null;
      if (m) {
        var keys = Object.keys(m);
        for (var i = 0; i < keys.length; i++) {
          var n = m[keys[i]] && m[keys[i]].note;
          var d = (n && (n.desc || n.text) || '').trim();
          if (d.length > 20) return { desc: d, source: 'STATE' };
        }
      }
    } catch (e) {}

    if (tries < MAX_TRIES) {
      setTimeout(extractAndSend, INTERVAL);
      return null;
    }
    return { desc: '', source: 'TIMEOUT' };
  }

  function noteId() {
    var p = location.pathname;
    var m = p.match(/\/explore\/([^/?#]+)/);
    return m ? m[1] : '';
  }

  function getImageUrls() {
    try {
      var m = window.__INITIAL_STATE__ && window.__INITIAL_STATE__.note ? window.__INITIAL_STATE__.note.noteDetailMap : null;
      if (m) {
        var keys = Object.keys(m);
        for (var i = 0; i < keys.length; i++) {
          var n = m[keys[i]] && m[keys[i]].note;
          var images = n && (n.imageList || n.images) || [];
          if (images.length > 0) {
            var urls = [];
            for (var j = 0; j < images.length; j++) {
              var img = images[j];
              var src = img && (img.urlOriginal || img.url || img.webpUrl || img.thumbnailUrl || img.src) || '';
              if (src) urls.push(src);
            }
            if (urls.length > 0) {
              console.log('[XHS content] from STATE:', urls.length, 'images');
              return urls;
            }
          }
        }
      }
    } catch (e) {}

    var domSelectors = [
      '.note-content img',
      '.note-content .image img',
      '[class*="gallery"] img',
      '[class*="imageItem"] img',
      '#detail-desc img',
      '.interact-img img',
      'img[width][height]'
    ];
    var urls = [];
    for (var si = 0; si < domSelectors.length; si++) {
      var els = document.querySelectorAll(domSelectors[si]);
      for (var ei = 0; ei < els.length; ei++) {
        var el = els[ei];
        var src = el.src || el.getAttribute('data-src') || el.getAttribute('srcset') || '';
        if (src && src.indexOf('xiaohongshu.com') !== -1 && urls.indexOf(src) === -1) {
          urls.push(src);
        }
      }
    }

    if (urls.length > 0) {
      console.log('[XHS content] from DOM:', urls.length, 'images');
    }
    return urls;
  }

  function extractAndSend() {
    var res = extract();
    if (!res) return;
    var imageUrls = getImageUrls();
    chrome.runtime.sendMessage({
      type: 'NOTE_CONTENT',
      noteId: noteId(),
      desc: res.desc,
      source: res.source,
      url: location.href,
      title: document.title,
      ts: Date.now(),
      imageUrls: imageUrls
    });
  }

  setTimeout(extractAndSend, 2500);
})();
