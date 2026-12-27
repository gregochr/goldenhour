/* Enhancements for index.html. Plain ES5, no dependencies, and without this script every word shows.
   The story rotator (first block) runs at every width. The rest is phone-only: it does nothing above
   720px, fully undoes itself when the viewport grows past it, and every rule that hides content there
   is scoped to html.js-phone. */

/* From the field: one story at a time, changing every 8 seconds. Each .slide in .rota is a story, so
   another story is one more block of HTML. */
(function () {
  'use strict';
  var root = document.querySelector('.rota');
  if (!root) return;
  var slides = Array.prototype.slice.call(root.querySelectorAll('.slide'));
  if (slides.length < 2) return;

  var DELAY = 8000;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var current = 0;
  var playing = true; // the reader's choice: Pause or picking a story turns it off
  var hovered = false;
  var focused = false;
  var offScreen = false;
  var timer = 0;

  var controls = document.createElement('div');
  controls.className = 'rota-controls';
  var play = document.createElement('button');
  play.type = 'button';
  play.className = 'btn ghost sm rota-play';
  var dots = document.createElement('div');
  dots.className = 'dots';
  var picks = slides.map(function (slide, i) {
    var b = document.createElement('button');
    var title = slide.querySelector('h3');
    b.type = 'button';
    b.setAttribute('aria-label', 'Show story ' + (i + 1) + ' of ' + slides.length + (title ? ': ' + title.textContent : ''));
    b.addEventListener('click', function () {
      playing = false;
      show(i);
      sync();
    });
    dots.appendChild(b);
    return b;
  });
  controls.appendChild(play);
  controls.appendChild(dots);

  function show(n) {
    current = n;
    slides.forEach(function (s, i) {
      var on = i === n;
      if (on) {
        s.classList.add('is-current');
        s.removeAttribute('inert');
        picks[i].setAttribute('aria-current', 'true');
      } else {
        s.classList.remove('is-current');
        s.setAttribute('inert', '');
        picks[i].removeAttribute('aria-current');
      }
    });
  }

  // Starts or stops the clock to match the state. A hold that ends starts a full interval again.
  function sync() {
    var still = !!(reduce && reduce.matches);
    play.hidden = still;
    play.textContent = playing ? 'Pause' : 'Play';
    var run = playing && !still && !hovered && !focused && !offScreen && document.visibilityState !== 'hidden';
    if (!run) {
      window.clearTimeout(timer);
      timer = 0;
    } else if (!timer) {
      timer = window.setTimeout(function () {
        timer = 0;
        show((current + 1) % slides.length);
        sync();
      }, DELAY);
    }
  }

  play.addEventListener('click', function () {
    playing = !playing;
    // Pressing Play is a request to move, so the pointer and focus on the button do not hold it.
    if (playing) { hovered = false; focused = false; }
    sync();
  });
  root.addEventListener('mouseenter', function () { hovered = true; sync(); });
  root.addEventListener('mouseleave', function () { hovered = false; sync(); });
  root.addEventListener('focusin', function () { focused = true; sync(); });
  root.addEventListener('focusout', function (e) {
    if (e.relatedTarget && root.contains(e.relatedTarget)) return;
    focused = false;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  if (reduce) {
    if (reduce.addEventListener) reduce.addEventListener('change', sync);
    else if (reduce.addListener) reduce.addListener(sync);
  }
  if (window.IntersectionObserver) {
    offScreen = true;
    new window.IntersectionObserver(function (entries) {
      offScreen = !entries[entries.length - 1].isIntersecting;
      sync();
    }).observe(root);
  }

  root.classList.add('is-live');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Stories from the field');
  root.appendChild(controls);
  show(0);
  sync();
})();

(function () {
  'use strict';
  if (!window.matchMedia) return;

  var QUERY = 'screen and (max-width:720px)';
  var mq = window.matchMedia(QUERY);
  var undo = null; // array of cleanup functions while in phone mode, else null

  function all(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function smoothBehavior() {
    var rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    return rm && rm.matches ? 'auto' : 'smooth';
  }

  /* Sticky section bar: mark the link of the section being read. */
  function sectionBar(cleanups) {
    var links = all('.secbar a');
    if (!links.length) return;
    var targets = [];
    links.forEach(function (a) {
      var el = document.getElementById(a.getAttribute('href').slice(1));
      if (el) targets.push({ link: a, el: el });
    });
    var watch = all('#plan, #field, #story, .close').concat(targets.map(function (t) { return t.el; }));
    var HEADER = 112;

    function update() {
      var line = window.innerHeight * 0.4;
      var active = null;
      targets.forEach(function (t) {
        var r = t.el.getBoundingClientRect();
        if (r.top <= line && r.bottom > HEADER) active = t;
      });
      targets.forEach(function (t) {
        if (t === active) t.link.setAttribute('aria-current', 'true');
        else t.link.removeAttribute('aria-current');
      });
    }

    var io = null;
    if (window.IntersectionObserver) {
      io = new IntersectionObserver(update, { rootMargin: '-' + HEADER + 'px 0px -60% 0px', threshold: 0 });
      watch.forEach(function (el) { io.observe(el); });
    }
    update();
    cleanups.push(function () {
      if (io) io.disconnect();
      targets.forEach(function (t) { t.link.removeAttribute('aria-current'); });
    });
  }

  /* One swipeable, snapping row with a dots control beneath it. With opts.fitHeight === false the
     scroller is never given an inline height (the cards share the tallest card's height in CSS);
     both the features and pricing carousels use that. */
  function carousel(scroller, regionLabel, dotLabel, cleanups, opts) {
    var fitHeight = !opts || opts.fitHeight !== false;
    var cards = all(':scope > *', scroller);
    if (!cards.length) return;
    scroller.setAttribute('tabindex', '0');
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', regionLabel);

    var dead = false;
    var current = 0;
    var dotScroll = false; // a dot tap or focus move is scrolling: update dots only, fit on settle
    var settleTimer = 0;
    var frame = 0;

    var dots = document.createElement('div');
    dots.className = 'dots';
    var buttons = cards.map(function (card, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('tabindex', '-1');
      b.setAttribute('aria-label', dotLabel(i, cards.length, card));
      b.addEventListener('click', function () { goTo(i); });
      dots.appendChild(b);
      return b;
    });
    scroller.parentNode.insertBefore(dots, scroller.nextSibling);

    function fit() {
      if (dead || !fitHeight) return;
      var cs = window.getComputedStyle(scroller);
      var pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      scroller.style.height = (cards[current].offsetHeight + pad) + 'px';
    }
    function setDots(n) {
      current = n;
      buttons.forEach(function (b, i) {
        if (i === n) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
    }
    function setCurrent(n) {
      setDots(n);
      fit();
    }
    function armSettle() {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(function () {
        dotScroll = false;
        fit();
      }, 160);
    }
    function goTo(i) {
      if (dead) return;
      var card = cards[i];
      dotScroll = true;
      setDots(i);
      var left = card.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
      scroller.scrollTo({ left: left, behavior: smoothBehavior() });
      armSettle();
    }
    setCurrent(0);

    // The scroller clips vertically to the active card, so IntersectionObserver ratios of taller
    // cards stay low; track the card nearest the scroller's left edge on scroll instead.
    function track() {
      frame = 0;
      if (dead) return;
      var edge = scroller.getBoundingClientRect().left;
      var best = 0;
      var bestDist = Infinity;
      cards.forEach(function (c, i) {
        var d = Math.abs(c.getBoundingClientRect().left - edge);
        if (d < bestDist) { best = i; bestDist = d; }
      });
      if (dotScroll) { setDots(best); armSettle(); }
      else if (best !== current) setCurrent(best);
    }
    function onScroll() {
      if (frame) return;
      frame = window.requestAnimationFrame(track);
    }
    scroller.addEventListener('scroll', onScroll, { passive: true });

    // Keyboard focus moving into an off-screen card brings that card into view.
    function onFocusIn(e) {
      if (dead) return;
      for (var i = 0; i < cards.length; i++) {
        if (cards[i].contains(e.target)) { goTo(i); return; }
      }
    }
    scroller.addEventListener('focusin', onFocusIn);

    // The first measurement can run before the stylesheet and web fonts apply, so re-fit whenever
    // a card changes size, and again once the page and fonts have loaded.
    var ro = null;
    if (fitHeight && window.ResizeObserver) {
      ro = new ResizeObserver(fit);
      cards.forEach(function (c) { ro.observe(c); });
    }
    var imgs = [];
    if (fitHeight) {
      window.addEventListener('resize', fit);
      window.addEventListener('orientationchange', fit);
      window.addEventListener('load', fit);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
      all('img', scroller).forEach(function (im) {
        if (!im.complete) { im.addEventListener('load', fit); imgs.push(im); }
      });
    }

    cleanups.push(function () {
      dead = true;
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      if (ro) ro.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
      window.removeEventListener('load', fit);
      imgs.forEach(function (im) { im.removeEventListener('load', fit); });
      if (fitHeight) {
        scroller.style.removeProperty('height');
        if (!scroller.getAttribute('style')) scroller.removeAttribute('style');
      }
      if (dots.parentNode) dots.parentNode.removeChild(dots);
      scroller.removeAttribute('tabindex');
      scroller.removeAttribute('role');
      scroller.removeAttribute('aria-label');
    });
  }

  function cardTitle(card) {
    var h = card.querySelector('h3');
    if (!h) return '';
    var clone = h.cloneNode(true);
    all('.pro', clone).forEach(function (p) { p.parentNode.removeChild(p); });
    return clone.textContent.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }

  function planSteps(cleanups) {
    var s = document.querySelector('#plan .feats');
    if (!s) return;
    carousel(s, 'Plan a shoot', function (i, n, card) {
      return 'Step ' + (i + 1) + ' of ' + n + ': ' + cardTitle(card);
    }, cleanups, { fitHeight: false });
  }

  function features(cleanups) {
    var s = document.querySelector('#features .feats');
    if (!s) return;
    carousel(s, 'Features', function (i, n, card) {
      return 'Feature ' + (i + 1) + ' of ' + n + ': ' + cardTitle(card);
    }, cleanups, { fitHeight: false });
  }

  function pricing(cleanups) {
    var s = document.querySelector('.prices');
    if (!s) return;
    carousel(s, 'Pricing plans', function (i, n, card) {
      var t = card.querySelector('.tier');
      return 'Plan ' + (i + 1) + ' of ' + n + ': ' + (t ? t.textContent.replace(/^\s+|\s+$/g, '') : '');
    }, cleanups, { fitHeight: false });
  }

  /* FAQ teasers: question is a disclosure button, answer paragraphs open on tap. */
  function faq(cleanups) {
    all('#faq .qs .qa').forEach(function (qa, i) {
      var h = qa.querySelector('h3');
      var ps = all(':scope > p', qa);
      if (!h || !ps.length) return;
      var id = 'faq-a-' + (i + 1);
      var body = document.createElement('div');
      body.className = 'qa-a';
      body.id = id;
      body.hidden = true;
      qa.insertBefore(body, ps[0]);
      // Move everything from the first to the last answer paragraph (whitespace text included)
      // so that undoing restores the original markup exactly.
      var run = [];
      for (var n = ps[0]; n; n = n.nextSibling) {
        run.push(n);
        if (n === ps[ps.length - 1]) break;
      }
      run.forEach(function (n) { body.appendChild(n); });

      var kids = Array.prototype.slice.call(h.childNodes);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', id);
      kids.forEach(function (k) { btn.appendChild(k); });
      h.appendChild(btn);
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', open ? 'false' : 'true');
        body.hidden = open;
      });

      cleanups.push(function () {
        kids.forEach(function (k) { h.appendChild(k); });
        if (btn.parentNode) btn.parentNode.removeChild(btn);
        while (body.firstChild) qa.insertBefore(body.firstChild, body);
        if (body.parentNode) body.parentNode.removeChild(body);
      });
    });
  }

  function enter() {
    if (undo) return;
    var cleanups = [];
    undo = cleanups;
    document.documentElement.classList.add('js-phone');
    sectionBar(cleanups);
    planSteps(cleanups);
    features(cleanups);
    pricing(cleanups);
    faq(cleanups);
  }

  function leave() {
    if (!undo) return;
    var cleanups = undo;
    undo = null;
    while (cleanups.length) cleanups.pop()();
    document.documentElement.classList.remove('js-phone');
  }

  function sync() {
    if (mq.matches) enter();
    else leave();
  }

  sync();
  if (mq.addEventListener) mq.addEventListener('change', sync);
  else if (mq.addListener) mq.addListener(sync);
})();
