// Plain old JavaScript on purpose: if app.js cannot run on an outdated browser, this still explains why.
(function () {
  function say(text) {
    var app = document.getElementById('app');
    // (.web-boot: the app is there and asks for the password)
    if (app && !window.__aeroStarted && !document.querySelector('.web-boot')) app.textContent = text;
  }
  // app.js has been read and run by then, however slow the network was; the first picture may follow a moment later
  window.addEventListener('load', function () {
    window.setTimeout(function () {
      say('Die App konnte nicht starten. Sie braucht iOS 16.4 oder neuer (bzw. einen aktuellen Browser). Bitte das System aktualisieren und die App neu öffnen.');
    }, 8000);
  });
  window.setTimeout(function () {
    if (document.readyState !== 'complete') say('Wird geladen … Bei langsamem Netz dauert das erste Öffnen etwas länger.');
  }, 8000);
})();
