/**
 * main.js — 메인페이지 전용
 * 01 메인 비주얼 : canvas 애니메이션 (세로 빛 라인 + 그라데이션 번짐)
 *
 * 동작 규칙
 *  - PC(min-width: 992px)에서만 canvas 실행, 모바일은 대체 이미지(<picture>) 노출
 *  - 로딩 전  : .is-loading  → CSS 그라데이션 포스터가 자리를 채움
 *  - 준비 완료 : .is-ready    → 첫 프레임 렌더 후 canvas 페이드인
 *  - 실패     : .is-fallback → canvas 미지원 / 렌더 에러 시 대체 이미지
 *  - 모션 축소 : .is-static   → prefers-reduced-motion 이면 정지 프레임 1장만 그림
 *  - 화면 밖 / 탭 비활성 시 루프 정지 (CPU·배터리 절약)
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------
   * 1. 그래픽 엔진 (DOM 의존 없음 — 대체 이미지 캡처에도 재사용)
   * ------------------------------------------------------------ */

  // 브랜드 컬러 (Figma: #BFC3F0 → #E25E25)
  var COLOR = {
    blue: [46, 52, 196],
    violet: [118, 62, 150],
    lavender: [191, 195, 240],
    salmon: [236, 160, 150],
    orange: [226, 94, 37],
    ember: [150, 36, 20]
  };

  var FIELD_SCALE = 8;     // 번짐 레이어 해상도 (1/8 로 그린 뒤 확대 → 자연스러운 블러)
  var RIB_GAP = 36;        // 세로 라인 간격 (1920 기준 px)
  var INTRO = 2.2;         // 인트로(라인 순차 등장) 시간(s)

  function rgba(c, a) {
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function easeOut(v) {
    return 1 - Math.pow(1 - v, 3);
  }

  // 타원형 radial 번짐
  function blob(ctx, x, y, rx, ry, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.45, rgba(color, alpha * 0.55));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) throw new Error('2D context unavailable');

    this.field = document.createElement('canvas');
    this.fctx = this.field.getContext('2d');
    if (!this.fctx) throw new Error('2D context unavailable');

    this.w = 0;
    this.h = 0;
    this.ribs = [];
  }

  Renderer.prototype.resize = function (w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.field.width = Math.max(2, Math.ceil(w / FIELD_SCALE));
    this.field.height = Math.max(2, Math.ceil(h / FIELD_SCALE));

    // 라인 목록 — 화면 폭에 비례한 간격, 라인마다 고유 위상
    var gap = Math.max(18, RIB_GAP * (w / 1920));
    var count = Math.ceil(w / gap) + 1;
    this.gap = gap;
    this.ribs = [];
    for (var i = 0; i < count; i++) {
      var x = i * gap;
      var r = x / w;
      this.ribs.push({
        x: x,
        // 왼쪽은 흐리고 오른쪽으로 갈수록 선명 (시안 기준)
        weight: 0.1 + 0.9 * Math.pow(clamp01((r - 0.04) / 0.7), 1.4),
        phase: Math.random() * Math.PI * 2,
        speed: 0.6 + Math.random() * 0.8,
        // 인트로: 오른쪽 → 왼쪽 순차 등장
        delay: (1 - r) * 1.2
      });
    }
  };

  // 번짐 레이어 — 저해상도 캔버스에 컬러 블롭을 그림
  Renderer.prototype.drawField = function (t) {
    var c = this.fctx;
    var w = this.field.width;
    var h = this.field.height;
    var s = Math.sin;

    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';

    // 좌상단 블루
    blob(c, w * (0.1 + 0.03 * s(t * 0.21)), h * (0.06 + 0.04 * s(t * 0.17)), w * 0.3, h * 0.4, COLOR.blue, 0.75);
    // 좌측 바이올렛
    blob(c, w * (0.18 + 0.03 * s(t * 0.13 + 1)), h * 0.46, w * 0.3, h * 0.16, COLOR.violet, 0.55);
    // 중앙 가로 밴드 (라벤더 → 살몬) — 시안의 빛 띠
    var bandY = 0.42 + 0.03 * s(t * 0.19);
    blob(c, w * (0.45 + 0.04 * s(t * 0.11)), h * (bandY + 0.03), w * 0.34, h * 0.11, COLOR.lavender, 0.55);
    blob(c, w * (0.66 + 0.03 * s(t * 0.15 + 2)), h * (bandY - 0.01), w * 0.36, h * 0.13, COLOR.salmon, 0.8);
    // 우측 오렌지
    blob(c, w * (0.98 + 0.02 * s(t * 0.23)), h * (0.6 + 0.06 * s(t * 0.12 + 3)), w * 0.36, h * 0.62, COLOR.orange, 1);
    blob(c, w * (0.86 + 0.03 * s(t * 0.18 + 1)), h * 0.9, w * 0.22, h * 0.25, COLOR.orange, 0.55);
    // 우상단 엠버
    blob(c, w * (0.74 + 0.04 * s(t * 0.09)), h * 0.02, w * 0.22, h * 0.22, COLOR.ember, 0.5);

    c.globalCompositeOperation = 'source-over';
  };

  Renderer.prototype.render = function (t) {
    var ctx = this.ctx;
    var w = this.w;
    var h = this.h;
    var f = this.field;
    var fw = f.width;
    var fh = f.height;
    var k = fw / w;           // 화면 좌표 → field 좌표
    var gap = this.gap;

    this.drawField(t);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // 1) 그라데이션 번짐 (베이스)
    ctx.drawImage(f, 0, 0, fw, fh, 0, 0, w, h);

    // 2) 유리 리브 굴절 — 각 칸에 주변 색을 압축해 다시 그려 결 표현
    // 3) 세로 빛 라인 — 칸 경계에 밝은 선 + 번짐
    var sweepX = (((t * 0.07) % 1.5) - 0.25) * w;   // 좌→우로 흐르는 하이라이트
    var sweepW = w * 0.16;

    for (var i = 0; i < this.ribs.length; i++) {
      var rib = this.ribs[i];
      var intro = easeOut(clamp01((t - rib.delay) / 1));
      if (intro <= 0) continue;

      var x = rib.x;
      var flicker = 0.82 + 0.18 * Math.sin(t * rib.speed + rib.phase);
      var d = (x - sweepX) / sweepW;
      var sweep = Math.exp(-d * d) * 0.9;
      var power = rib.weight * intro * (flicker + sweep);

      // 굴절 칸
      var srcX = Math.max(0, (x - gap * 0.9) * k);
      var srcW = Math.min(fw - srcX, gap * 2.2 * k);
      if (srcW > 0) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.5 * rib.weight * intro;
        ctx.drawImage(f, srcX, 0, srcW, fh, x, 0, gap, h);
      }

      // 빛 라인 (색은 밑에 깔린 번짐 색을 그대로 샘플링 → 밝은 영역에서만 빛남)
      var sx = Math.min(fw - 1, Math.max(0, x * k));
      ctx.globalCompositeOperation = 'lighter';

      ctx.globalAlpha = Math.min(1, 0.35 * power);   // 넓은 글로우
      ctx.drawImage(f, sx, 0, 1, fh, x - gap * 0.35, 0, gap * 0.35, h);

      ctx.globalAlpha = Math.min(1, 0.9 * power);    // 선
      ctx.drawImage(f, sx, 0, 1, fh, x - 1.5, 0, 2, h);

      ctx.globalAlpha = Math.min(1, 0.6 * power);    // 코어 하이라이트
      ctx.drawImage(f, sx, 0, 1, fh, x - 0.5, 0, 1, h);
    }

    // 4) 하단·좌측 비네팅 — 타이틀 가독성 확보
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    var vg = ctx.createLinearGradient(0, h * 0.55, 0, h);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, h * 0.55, w, h * 0.45);
  };

  /* ------------------------------------------------------------
   * 2. 메인 비주얼 컨트롤러 (상태 · 반응형 · 접근성)
   * ------------------------------------------------------------ */

  var PC_QUERY = '(min-width: 992px)';           // $breakpoint-lg: 991px
  var REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

  function MainVisual(el) {
    this.el = el;
    this.canvas = el.querySelector('.main-visual__canvas');
    this.renderer = null;
    this.raf = 0;
    this.running = false;
    this.inView = true;
    this.start = 0;
    this.mqPc = window.matchMedia(PC_QUERY);
    this.mqReduce = window.matchMedia(REDUCE_QUERY);

    this.loop = this.loop.bind(this);
    this.sync = this.sync.bind(this);
    this.onResize = this.onResize.bind(this);

    this.bind();
    this.sync();
  }

  MainVisual.prototype.setState = function (state) {
    var cl = this.el.classList;
    cl.remove('is-loading', 'is-ready', 'is-fallback');
    cl.add(state);
  };

  MainVisual.prototype.fail = function (err) {
    this.stop();
    this.failed = true;
    this.setState('is-fallback');
    if (err && window.console) console.warn('[main-visual] canvas fallback:', err);
  };

  // 현재 환경(PC/모바일, 모션 설정)에 맞춰 실행 상태를 맞춤
  MainVisual.prototype.sync = function () {
    if (this.failed) return;

    if (!this.mqPc.matches) {               // 모바일 → 대체 이미지
      this.stop();
      this.setState('is-fallback');
      return;
    }

    if (!this.renderer) {
      try {
        if (!this.canvas || !this.canvas.getContext) throw new Error('canvas unsupported');
        this.renderer = new Renderer(this.canvas);
      } catch (e) {
        this.fail(e);
        return;
      }
    }

    this.onResize();
    this.el.classList.toggle('is-static', this.mqReduce.matches);

    if (this.mqReduce.matches) {
      this.stop();
      this.draw(INTRO + 4);                 // 인트로 없이 완성된 정지 프레임 1장
    } else {
      this.play();
    }
  };

  MainVisual.prototype.draw = function (t) {
    try {
      this.renderer.render(t);
      if (!this.el.classList.contains('is-ready')) this.setState('is-ready');
    } catch (e) {
      this.fail(e);
    }
  };

  MainVisual.prototype.play = function () {
    if (this.running || !this.inView || document.hidden) return;
    this.running = true;
    // 재개 시 시간 이어붙이기 (인트로 재생은 최초 1회만)
    this.start = performance.now() - (this.elapsed || 0);
    this.raf = requestAnimationFrame(this.loop);
  };

  MainVisual.prototype.stop = function () {
    if (this.running) this.elapsed = performance.now() - this.start;
    this.running = false;
    cancelAnimationFrame(this.raf);
  };

  MainVisual.prototype.loop = function (now) {
    if (!this.running) return;
    this.draw((now - this.start) / 1000);
    if (this.running) this.raf = requestAnimationFrame(this.loop);
  };

  MainVisual.prototype.onResize = function () {
    if (!this.renderer || !this.mqPc.matches) return;
    var rect = this.el.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);  // 고해상도 과부하 방지
    this.renderer.resize(rect.width, rect.height, dpr);
    if (!this.running && this.mqReduce.matches) this.draw(INTRO + 4);
  };

  MainVisual.prototype.bind = function () {
    var self = this;
    var timer;

    function listen(mq, fn) {
      if (mq.addEventListener) mq.addEventListener('change', fn);
      else if (mq.addListener) mq.addListener(fn);   // Safari 13 이하
    }
    listen(this.mqPc, this.sync);
    listen(this.mqReduce, this.sync);

    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(self.onResize, 150);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) self.stop();
      else self.sync();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        self.inView = entries[0].isIntersecting;
        if (self.inView) self.sync();
        else self.stop();
      }).observe(this.el);
    }
  };

  /* ------------------------------------------------------------
   * 3. 실행
   * ------------------------------------------------------------ */
  window.MainVisualRenderer = Renderer;   // 대체 이미지 제작(캡처)용

  function init() {
    var el = document.getElementById('mainVisual');
    if (el) new MainVisual(el);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
