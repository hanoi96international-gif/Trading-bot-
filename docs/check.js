// Plain old JavaScript on purpose: if app.js cannot run on an outdated browser, this still explains why.
(function () {
  window.setTimeout(function () {
    if (window.__aeroStarted || document.querySelector('.web-boot')) return;
    var app = document.getElementById('app');
    if (!app) return;
    app.textContent =
      'Die App konnte nicht starten. Sie braucht iOS 16.4 oder neuer (bzw. einen aktuellen Browser). Bitte das System aktualisieren und die App neu öffnen.';
  }, 8000);
})();
