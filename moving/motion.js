/* 小動態：往下滑淡入、評論數字跳動。系統開了「減少動態效果」就全部不做 */
(function(){
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) return;
  var SEL = '.sec h2, .sec .sub, .flow li, .card, .rev, .me-card, .feature > *';
  var io = new IntersectionObserver(function(es){
    es.forEach(function(e){
      if (!e.isIntersecting) return;
      e.target.classList.add('rv-in');
      io.unobserve(e.target);
    });
  }, {rootMargin:'0px 0px -8% 0px', threshold:0.08});
  function scan(){
    var list = document.querySelectorAll(SEL), i = 0;
    list.forEach(function(el){
      if (el.classList.contains('rv')) return;
      var r = el.getBoundingClientRect();
      if (r.width && r.top < innerHeight) return;        // 一打開就看得到的不動
      el.classList.add('rv');
      // 同一排的卡片依序出現
      el.style.transitionDelay = ((i++ % 4) * 70) + 'ms';
      io.observe(el);
    });
  }
  function countUp(el){
    var to = +el.dataset.to, t0 = null, dur = 1200;
    function step(t){
      if (!t0) t0 = t;
      var p = Math.min((t - t0) / dur, 1);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    }
    el.textContent = '0';
    requestAnimationFrame(step);
  }
  var co = new IntersectionObserver(function(es){
    es.forEach(function(e){ if (e.isIntersecting){ countUp(e.target); co.unobserve(e.target); } });
  }, {threshold:0.6});
  function init(){
    document.querySelectorAll('.cnt[data-to]').forEach(function(el){ co.observe(el); });
    scan(); setTimeout(scan, 600); setTimeout(scan, 1800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  addEventListener('hashchange', function(){ setTimeout(scan, 80); setTimeout(scan, 700); });
})();
