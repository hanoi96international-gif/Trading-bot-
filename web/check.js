// Plain old JavaScript on purpose: if app.js cannot run on an outdated WebView, this still explains why.
(function () {
  function say(text) {
    var app = document.getElementById('app');
    if (app && !window.__aeroStarted) app.textContent = text;
  }
  // app.js has been read and run by then, however long the phone needed: not started means it cannot
  window.addEventListener('load', function () {
    say('Die App konnte nicht starten. Bitte im Play Store „Android System WebView“ (oder Chrome) aktualisieren und die App neu öffnen.');
  });
  window.setTimeout(function () {
    say('Wird geladen … Der erste Start nach einem Update dauert auf manchen Handys etwas länger.');
  }, 8000);
})();
