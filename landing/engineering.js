/* engineering.html: marks the contents link for the section being read (aria-current="true").
   Progressive enhancement only: without JavaScript nothing is marked and the contents list is
   an ordinary list of anchor links. Plain ES5, no dependencies. */
(function () {
  'use strict';

  var heads = Array.prototype.slice.call(document.querySelectorAll('.eng-body h2[id]'));
  var links = Array.prototype.slice.call(document.querySelectorAll('.eng-toc a[href^="#"]'));
  if (!heads.length || !links.length) return;

  var current = null;
  var queued = false;

  // The section being read is the last heading at or above this line (40% down the viewport).
  function update() {
    queued = false;
    var line = Math.round(window.innerHeight * 0.4);
    var id = heads[0].id;
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].getBoundingClientRect().top <= line) id = heads[i].id;
    }
    // At the very bottom a short last section may never reach the line, so it wins outright.
    if (window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 2) {
      id = heads[heads.length - 1].id;
    }
    if (id === current) return;
    current = id;
    links.forEach(function (a) {
      if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }

  function schedule() {
    if (!window.requestAnimationFrame) return update();
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(update);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('hashchange', schedule);
  window.addEventListener('load', schedule);
  update();
})();
