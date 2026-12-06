// ==UserScript==
// @name         圣杯满溢之夜 - 出生设置（家世·回路）
// @namespace    https://github.com/overgreen1996/cupnight-userscripts
// @version      1.3
// @description  指定御主的家世与魔术回路等级；城市/性别/名字仍由游戏自己随机（标题画面的选项照常生效）。只选一项时反复向服务器要种子（可正常上报），两项都选时改本地种子（不上报）
// @author       overgreen1996
// @license      MIT
// @homepageURL  https://github.com/overgreen1996/cupnight-userscripts
// @supportURL   https://github.com/overgreen1996/cupnight-userscripts/issues
// @downloadURL  https://raw.githubusercontent.com/overgreen1996/cupnight-userscripts/main/%E5%87%BA%E7%94%9F%E8%AE%BE%E7%BD%AE.user.js
// @updateURL    https://raw.githubusercontent.com/overgreen1996/cupnight-userscripts/main/%E5%87%BA%E7%94%9F%E8%AE%BE%E7%BD%AE.user.js
// @run-at       document-end
// @match        https://holygrailwargame.cupnight.workers.dev/*
// @match        http://holygrailwargame.cupnight.workers.dev/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const BIRTH_KEY = 'oc_birth_pref';
  const ORIGIN_LIST = [
    { id: 'noble', cn: '名门魔术家族的长子', min: 3, max: 5 },
    { id: 'noble2', cn: '名门魔术家族的次子', min: 3, max: 5 },
    { id: 'fallen', cn: '没落的魔术家族', min: 2, max: 4 },
    { id: 'church', cn: '圣堂教会神父之家', min: 2, max: 4 },
    { id: 'exorcist', cn: '退魔家族', min: 1, max: 4 },
    { id: 'common', cn: '普通家庭', min: 1, max: 3 },
    { id: 'orphan', cn: '河边的孤儿院', min: 1, max: 4 },
    { id: 'apostle', cn: '迁居到这座城市的死徒', min: 2, max: 5 },
    { id: 'retainer', cn: '侍奉名门的家族', min: 1, max: 3 },
    { id: 'hybrid', cn: '混血一族的孩子', min: 1, max: 3 },
    { id: 'atlas', cn: '阿特拉斯院炼金术师家族', min: 2, max: 4 },
    { id: 'homun', cn: '被造出的孩子', min: 4, max: 5 }
  ];
  const CIRC_NAME = ['', 'E', 'D', 'C', 'B', 'A'];
  let ORIG_NEWLIFE = null;
  let ORIG_FETCH = null;

  function getBirthPref() {
    try {
      const raw = localStorage.getItem(BIRTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setBirthPref(p) {
    try {
      if (p && (p.origin || p.circuit)) localStorage.setItem(BIRTH_KEY, JSON.stringify(p));
      else localStorage.removeItem(BIRTH_KEY);
    } catch (e) {}
  }

  // 按条件遍历种子去找一个符合要求的人生（newLife 是纯计算，重掷无副作用）
  function installBirthHook() {
    if (typeof Sim === 'undefined' || typeof Sim.newLife !== 'function') return;
    if (Sim.newLife.__ocBirthHooked) return;
    const origNewLife = Sim.newLife;
    ORIG_NEWLIFE = origNewLife;
    Sim.newLife = function (opt) {
      const pref = getBirthPref();
      if (!pref || (!pref.origin && !pref.circuit)) return origNewLife.apply(this, arguments);
      // 只选了一项：种子由服务器给（可能已经在 installSeedLoop 里换到符合的），这里不再动
      if (!(pref.origin && pref.circuit)) return origNewLife.apply(this, arguments);
      const base = (opt && Number.isInteger(opt.seed)) ? opt.seed : Math.floor(Math.random() * 0x7fffffff);
      for (let i = 0; i < 1200; i++) {
        let st = null;
        try { st = origNewLife.call(Sim, Object.assign({}, opt, { seed: base + i })); } catch (e) { break; }
        if (!st) continue;
        if (pref.origin && st.origin !== pref.origin) continue;
        if (pref.circuit && Number(st.circuit) !== Number(pref.circuit)) continue;
        return st;
      }
      return origNewLife.apply(this, arguments);
    };
    Sim.newLife.__ocBirthHooked = true;
  }

  // 用引擎算一下「这个种子会生成什么样的人生」，看是否符合条件
  function seedMatches(seed, pref) {
    if (!ORIG_NEWLIFE || seed == null) return false;
    try {
      const st = ORIG_NEWLIFE.call(Sim, { seed: seed });
      if (!st) return false;
      if (pref.origin && st.origin !== pref.origin) return false;
      if (pref.circuit && Number(st.circuit) !== Number(pref.circuit)) return false;
      return true;
    } catch (e) { return false; }
  }

  // 只选一项时：反复向服务器要种子，直到拿到符合条件的那一个。
  // 这样种子始终来自服务器，结算校验能对上，这一生可以正常上报。
  function installSeedLoop() {
    if (ORIG_FETCH) return;
    ORIG_FETCH = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : ((input && input.url) || '');
      if (url.indexOf('/api/life/start') < 0) return ORIG_FETCH(input, init);
      const pref = getBirthPref();
      const single = pref && ((pref.origin && !pref.circuit) || (!pref.origin && pref.circuit));
      if (!single || !ORIG_NEWLIFE) return ORIG_FETCH(input, init);
      return (async function () {
        let last = null;
        for (let i = 0; i < 8; i++) {
          const r = await ORIG_FETCH(input, init);
          let j = null;
          try { j = await r.clone().json(); } catch (e) { j = null; }
          // 失败（限流/网络）：退回上一次成功的那份，别让游戏误判成离线
          if (!j || !j.ok || !j.verified || j.seed == null) return last || r;
          last = r;
          if (seedMatches(j.seed, pref)) return r;
          await new Promise(function (res) { setTimeout(res, 200); });
        }
        return last;
      })();
    };
  }

  function mount() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', mount); return; }
    if (document.getElementById('ocBirthBtn')) return;

    const btn = document.createElement('button');
    btn.id = 'ocBirthBtn';
    btn.textContent = '出生';
    btn.style.cssText = 'position:fixed;right:12px;bottom:44px;z-index:2147483647;background:rgba(28,22,36,0.92);color:#9fd3b0;border:1px solid rgba(152,201,163,0.65);border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,0.45);cursor:pointer;';

    const box = document.createElement('div');
    box.style.cssText = 'display:none;position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.75);align-items:center;justify-content:center;padding:18px;';
    box.innerHTML = '<div style="width:100%;max-width:340px;background:#16131c;border:1px solid rgba(152,201,163,0.4);border-radius:12px;padding:16px;color:#eee8dc;font-size:14px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong style="color:#9fd3b0;">出生设置</strong><button id="ocBirthClose" style="background:none;border:none;color:#aaa;font-size:18px;padding:4px 8px;cursor:pointer;">✕</button></div>'
      + '<div style="font-size:12px;color:#a39cb0;margin-bottom:8px;">城市、性别、名字仍由游戏自己随机（标题画面的选项照常生效）。</div>'
      + '<div style="font-size:11.5px;color:#8e8899;margin-bottom:8px;line-height:1.5;border-left:2px solid rgba(228,196,125,0.4);padding-left:8px;">只选其中一项的时候，会反复向服务器要种子直到拿到符合的（种子始终来自服务器，可以正常上报）；两项都选的时候，会直接改种子，这一生无法上传到服务器（无法将局派出）。</div>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin-bottom:4px;">家世</div>'
      + '<select id="ocBOrigin" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin:10px 0 4px;">魔术回路</div>'
      + '<select id="ocBCircuit" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div id="ocBHint" style="font-size:11.5px;color:#8e8899;margin-top:8px;line-height:1.5;"></div>'
      + '<div style="display:flex;gap:8px;margin-top:12px;">'
      + '<button id="ocBApply" style="flex:1;background:rgba(152,201,163,0.16);border:1px solid rgba(152,201,163,0.45);color:#bfe6c7;border-radius:6px;padding:7px;font-size:13px;cursor:pointer;">应用</button>'
      + '<button id="ocBClear" style="flex:none;background:rgba(255,120,120,0.12);border:1px solid rgba(255,120,120,0.35);color:#f5b4b4;border-radius:6px;padding:7px 14px;font-size:13px;cursor:pointer;">清除</button>'
      + '</div></div>';

    function render() {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit'), hint = box.querySelector('#ocBHint');
      const pref = getBirthPref() || {};
      if (!os.options.length) {
        os.innerHTML = '<option value="">任意</option>' + ORIGIN_LIST.map(o => '<option value="' + o.id + '">' + o.cn + '（回路 ' + o.min + '-' + CIRC_NAME[o.max] + '）</option>').join('');
      }
      if (pref.origin && ORIGIN_LIST.some(o => o.id === pref.origin)) os.value = pref.origin;
      const cur = ORIGIN_LIST.find(o => o.id === os.value) || null;
      const rMin = cur ? cur.min : 1, rMax = cur ? cur.max : 5;
      const opts = ['<option value="">任意</option>'];
      for (let n = rMin; n <= rMax; n++) opts.push('<option value="' + n + '">' + n + '（' + CIRC_NAME[n] + ' 级）</option>');
      cs.innerHTML = opts.join('');
      cs.value = (pref.circuit && pref.circuit >= rMin && pref.circuit <= rMax) ? String(pref.circuit) : '';
      const on = pref.origin || pref.circuit;
      const originCn = cur ? cur.cn : '任意家世';
      hint.textContent = on
        ? ('当前：' + originCn + ' · 回路 ' + (pref.circuit ? (CIRC_NAME[pref.circuit] + ' 级') : '任意') + '（下次点「降生」生效）')
        : '未设置。选好家世与回路后点「应用」，下次点「降生」时生效。';
      os.onchange = render;
    }

    box.querySelector('#ocBApply').onclick = () => {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit');
      setBirthPref({ origin: os.value, circuit: cs.value ? Number(cs.value) : null });
      render();
    };
    box.querySelector('#ocBClear').onclick = () => { setBirthPref(null); render(); };
    box.querySelector('#ocBirthClose').onclick = () => { box.style.display = 'none'; };
    box.onclick = e => { if (e.target === box) box.style.display = 'none'; };

    btn.onclick = () => { render(); box.style.display = 'flex'; };

    document.body.appendChild(btn);
    document.body.appendChild(box);
    render();
  }

  mount();
  installSeedLoop();
  let tries = 0;
  (function waitSim() {
    if (typeof Sim !== 'undefined' && Sim.newLife) { installBirthHook(); return; }
    if (++tries < 120) setTimeout(waitSim, 250);
  })();
})();
// ==UserScript==
// @name         圣杯满溢之夜 - 出生设置（家世·回路）
// @namespace    https://cupnight.local/birth
// @version      1.2
// @description  指定御主的家世与魔术回路等级；城市/性别/名字仍由游戏自己随机（标题画面的选项照常生效）。只选一项时反复向服务器要种子（可正常上报），两项都选时改本地种子（不上报）
// @author       You
// @run-at       document-end
// @match        https://holygrailwargame.cupnight.workers.dev/*
// @match        http://holygrailwargame.cupnight.workers.dev/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const BIRTH_KEY = 'oc_birth_pref';
  const ORIGIN_LIST = [
    { id: 'noble', cn: '名门魔术家族的长子', min: 3, max: 5 },
    { id: 'noble2', cn: '名门魔术家族的次子', min: 3, max: 5 },
    { id: 'fallen', cn: '没落的魔术家族', min: 2, max: 4 },
    { id: 'church', cn: '圣堂教会神父之家', min: 2, max: 4 },
    { id: 'exorcist', cn: '退魔家族', min: 1, max: 4 },
    { id: 'common', cn: '普通家庭', min: 1, max: 3 },
    { id: 'orphan', cn: '河边的孤儿院', min: 1, max: 4 },
    { id: 'apostle', cn: '迁居到这座城市的死徒', min: 2, max: 5 },
    { id: 'retainer', cn: '侍奉名门的家族', min: 1, max: 3 },
    { id: 'hybrid', cn: '混血一族的孩子', min: 1, max: 3 },
    { id: 'atlas', cn: '阿特拉斯院炼金术师家族', min: 2, max: 4 },
    { id: 'homun', cn: '被造出的孩子', min: 4, max: 5 }
  ];
  const CIRC_NAME = ['', 'E', 'D', 'C', 'B', 'A'];
  let ORIG_NEWLIFE = null;
  let ORIG_FETCH = null;

  function getBirthPref() {
    try {
      const raw = localStorage.getItem(BIRTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setBirthPref(p) {
    try {
      if (p && (p.origin || p.circuit)) localStorage.setItem(BIRTH_KEY, JSON.stringify(p));
      else localStorage.removeItem(BIRTH_KEY);
    } catch (e) {}
  }

  // 按条件遍历种子去找一个符合要求的人生（newLife 是纯计算，重掷无副作用）
  function installBirthHook() {
    if (typeof Sim === 'undefined' || typeof Sim.newLife !== 'function') return;
    if (Sim.newLife.__ocBirthHooked) return;
    const origNewLife = Sim.newLife;
    ORIG_NEWLIFE = origNewLife;
    Sim.newLife = function (opt) {
      const pref = getBirthPref();
      if (!pref || (!pref.origin && !pref.circuit)) return origNewLife.apply(this, arguments);
      // 只选了一项：种子由服务器给（可能已经在 installSeedLoop 里换到符合的），这里不再动
      if (!(pref.origin && pref.circuit)) return origNewLife.apply(this, arguments);
      const base = (opt && Number.isInteger(opt.seed)) ? opt.seed : Math.floor(Math.random() * 0x7fffffff);
      for (let i = 0; i < 1200; i++) {
        let st = null;
        try { st = origNewLife.call(Sim, Object.assign({}, opt, { seed: base + i })); } catch (e) { break; }
        if (!st) continue;
        if (pref.origin && st.origin !== pref.origin) continue;
        if (pref.circuit && Number(st.circuit) !== Number(pref.circuit)) continue;
        return st;
      }
      return origNewLife.apply(this, arguments);
    };
    Sim.newLife.__ocBirthHooked = true;
  }

  // 用引擎算一下「这个种子会生成什么样的人生」，看是否符合条件
  function seedMatches(seed, pref) {
    if (!ORIG_NEWLIFE || seed == null) return false;
    try {
      const st = ORIG_NEWLIFE.call(Sim, { seed: seed });
      if (!st) return false;
      if (pref.origin && st.origin !== pref.origin) return false;
      if (pref.circuit && Number(st.circuit) !== Number(pref.circuit)) return false;
      return true;
    } catch (e) { return false; }
  }

  // 只选一项时：反复向服务器要种子，直到拿到符合条件的那一个。
  // 这样种子始终来自服务器，结算校验能对上，这一生可以正常上报。
  function installSeedLoop() {
    if (ORIG_FETCH) return;
    ORIG_FETCH = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : ((input && input.url) || '');
      if (url.indexOf('/api/life/start') < 0) return ORIG_FETCH(input, init);
      const pref = getBirthPref();
      const single = pref && ((pref.origin && !pref.circuit) || (!pref.origin && pref.circuit));
      if (!single || !ORIG_NEWLIFE) return ORIG_FETCH(input, init);
      return (async function () {
        let last = null;
        for (let i = 0; i < 8; i++) {
          const r = await ORIG_FETCH(input, init);
          let j = null;
          try { j = await r.clone().json(); } catch (e) { j = null; }
          // 失败（限流/网络）：退回上一次成功的那份，别让游戏误判成离线
          if (!j || !j.ok || !j.verified || j.seed == null) return last || r;
          last = r;
          if (seedMatches(j.seed, pref)) return r;
          await new Promise(function (res) { setTimeout(res, 200); });
        }
        return last;
      })();
    };
  }

  function mount() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', mount); return; }
    if (document.getElementById('ocBirthBtn')) return;

    const btn = document.createElement('button');
    btn.id = 'ocBirthBtn';
    btn.textContent = '出生';
    btn.style.cssText = 'position:fixed;right:12px;bottom:44px;z-index:2147483647;background:rgba(28,22,36,0.92);color:#9fd3b0;border:1px solid rgba(152,201,163,0.65);border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,0.45);cursor:pointer;';

    const box = document.createElement('div');
    box.style.cssText = 'display:none;position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.75);align-items:center;justify-content:center;padding:18px;';
    box.innerHTML = '<div style="width:100%;max-width:340px;background:#16131c;border:1px solid rgba(152,201,163,0.4);border-radius:12px;padding:16px;color:#eee8dc;font-size:14px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong style="color:#9fd3b0;">出生设置</strong><button id="ocBirthClose" style="background:none;border:none;color:#aaa;font-size:18px;padding:4px 8px;cursor:pointer;">✕</button></div>'
      + '<div style="font-size:12px;color:#a39cb0;margin-bottom:8px;">城市、性别、名字仍由游戏自己随机（标题画面的选项照常生效）。</div>'
      + '<div style="font-size:11.5px;color:#8e8899;margin-bottom:8px;line-height:1.5;border-left:2px solid rgba(228,196,125,0.4);padding-left:8px;">只选其中一项的时候，会反复向服务器要种子直到拿到符合的（种子始终来自服务器，可以正常上报）；两项都选的时候，会直接改种子，这一生无法上传到服务器（无法将局派出）。</div>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin-bottom:4px;">家世</div>'
      + '<select id="ocBOrigin" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin:10px 0 4px;">魔术回路</div>'
      + '<select id="ocBCircuit" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div id="ocBHint" style="font-size:11.5px;color:#8e8899;margin-top:8px;line-height:1.5;"></div>'
      + '<div style="display:flex;gap:8px;margin-top:12px;">'
      + '<button id="ocBApply" style="flex:1;background:rgba(152,201,163,0.16);border:1px solid rgba(152,201,163,0.45);color:#bfe6c7;border-radius:6px;padding:7px;font-size:13px;cursor:pointer;">应用</button>'
      + '<button id="ocBClear" style="flex:none;background:rgba(255,120,120,0.12);border:1px solid rgba(255,120,120,0.35);color:#f5b4b4;border-radius:6px;padding:7px 14px;font-size:13px;cursor:pointer;">清除</button>'
      + '</div></div>';

    function render() {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit'), hint = box.querySelector('#ocBHint');
      const pref = getBirthPref() || {};
      if (!os.options.length) {
        os.innerHTML = '<option value="">任意</option>' + ORIGIN_LIST.map(o => '<option value="' + o.id + '">' + o.cn + '（回路 ' + o.min + '-' + CIRC_NAME[o.max] + '）</option>').join('');
      }
      if (pref.origin && ORIGIN_LIST.some(o => o.id === pref.origin)) os.value = pref.origin;
      const cur = ORIGIN_LIST.find(o => o.id === os.value) || null;
      const rMin = cur ? cur.min : 1, rMax = cur ? cur.max : 5;
      const opts = ['<option value="">任意</option>'];
      for (let n = rMin; n <= rMax; n++) opts.push('<option value="' + n + '">' + n + '（' + CIRC_NAME[n] + ' 级）</option>');
      cs.innerHTML = opts.join('');
      cs.value = (pref.circuit && pref.circuit >= rMin && pref.circuit <= rMax) ? String(pref.circuit) : '';
      const on = pref.origin || pref.circuit;
      const originCn = cur ? cur.cn : '任意家世';
      hint.textContent = on
        ? ('当前：' + originCn + ' · 回路 ' + (pref.circuit ? (CIRC_NAME[pref.circuit] + ' 级') : '任意') + '（下次点「降生」生效）')
        : '未设置。选好家世与回路后点「应用」，下次点「降生」时生效。';
      os.onchange = render;
    }

    box.querySelector('#ocBApply').onclick = () => {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit');
      setBirthPref({ origin: os.value, circuit: cs.value ? Number(cs.value) : null });
      render();
    };
    box.querySelector('#ocBClear').onclick = () => { setBirthPref(null); render(); };
    box.querySelector('#ocBirthClose').onclick = () => { box.style.display = 'none'; };
    box.onclick = e => { if (e.target === box) box.style.display = 'none'; };

    btn.onclick = () => { render(); box.style.display = 'flex'; };

    document.body.appendChild(btn);
    document.body.appendChild(box);
    render();
  }

  mount();
  installSeedLoop();
  let tries = 0;
  (function waitSim() {
    if (typeof Sim !== 'undefined' && Sim.newLife) { installBirthHook(); return; }
    if (++tries < 120) setTimeout(waitSim, 250);
  })();
})();
// ==UserScript==
// @name         圣杯满溢之夜 - 出生设置（家世·回路）
// @namespace    https://cupnight.local/birth
// @version      1.0
// @description  指定御主的家世与魔术回路等级；城市/性别/名字仍由游戏自己随机（标题画面的选项照常生效）
// @author       You
// @run-at       document-end
// @match        https://holygrailwargame.cupnight.workers.dev/*
// @match        http://holygrailwargame.cupnight.workers.dev/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const BIRTH_KEY = 'oc_birth_pref';
  const ORIGIN_LIST = [
    { id: 'noble', cn: '名门魔术家族的长子', min: 3, max: 5 },
    { id: 'noble2', cn: '名门魔术家族的次子', min: 3, max: 5 },
    { id: 'fallen', cn: '没落的魔术家族', min: 2, max: 4 },
    { id: 'church', cn: '圣堂教会神父之家', min: 2, max: 4 },
    { id: 'exorcist', cn: '退魔家族', min: 1, max: 4 },
    { id: 'common', cn: '普通家庭', min: 1, max: 3 },
    { id: 'orphan', cn: '河边的孤儿院', min: 1, max: 4 },
    { id: 'apostle', cn: '迁居到这座城市的死徒', min: 2, max: 5 },
    { id: 'retainer', cn: '侍奉名门的家族', min: 1, max: 3 },
    { id: 'hybrid', cn: '混血一族的孩子', min: 1, max: 3 },
    { id: 'atlas', cn: '阿特拉斯院炼金术师家族', min: 2, max: 4 },
    { id: 'homun', cn: '被造出的孩子', min: 4, max: 5 }
  ];
  const CIRC_NAME = ['', 'E', 'D', 'C', 'B', 'A'];

  function getBirthPref() {
    try {
      const raw = localStorage.getItem(BIRTH_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setBirthPref(p) {
    try {
      if (p && (p.origin || p.circuit)) localStorage.setItem(BIRTH_KEY, JSON.stringify(p));
      else localStorage.removeItem(BIRTH_KEY);
    } catch (e) {}
  }

  // 按条件遍历种子去找一个符合要求的人生（newLife 是纯计算，重掷无副作用）
  function installBirthHook() {
    if (typeof Sim === 'undefined' || typeof Sim.newLife !== 'function') return;
    if (Sim.newLife.__ocBirthHooked) return;
    const origNewLife = Sim.newLife;
    Sim.newLife = function (opt) {
      const pref = getBirthPref();
      if (!pref || (!pref.origin && !pref.circuit)) return origNewLife.apply(this, arguments);
      const base = (opt && Number.isInteger(opt.seed)) ? opt.seed : Math.floor(Math.random() * 0x7fffffff);
      for (let i = 0; i < 1200; i++) {
        let st = null;
        try { st = origNewLife.call(Sim, Object.assign({}, opt, { seed: base + i })); } catch (e) { break; }
        if (!st) continue;
        if (pref.origin && st.origin !== pref.origin) continue;
        if (pref.circuit && Number(st.circuit) !== Number(pref.circuit)) continue;
        return st;
      }
      return origNewLife.apply(this, arguments);
    };
    Sim.newLife.__ocBirthHooked = true;
  }

  function mount() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', mount); return; }
    if (document.getElementById('ocBirthBtn')) return;

    const btn = document.createElement('button');
    btn.id = 'ocBirthBtn';
    btn.textContent = '出生';
    btn.style.cssText = 'position:fixed;right:12px;bottom:44px;z-index:2147483647;background:rgba(28,22,36,0.92);color:#9fd3b0;border:1px solid rgba(152,201,163,0.65);border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;box-shadow:0 4px 14px rgba(0,0,0,0.45);cursor:pointer;';

    const box = document.createElement('div');
    box.style.cssText = 'display:none;position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,0.75);align-items:center;justify-content:center;padding:18px;';
    box.innerHTML = '<div style="width:100%;max-width:340px;background:#16131c;border:1px solid rgba(152,201,163,0.4);border-radius:12px;padding:16px;color:#eee8dc;font-size:14px;">'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><strong style="color:#9fd3b0;">出生设置</strong><button id="ocBirthClose" style="background:none;border:none;color:#aaa;font-size:18px;padding:4px 8px;cursor:pointer;">✕</button></div>'
      + '<div style="font-size:12px;color:#a39cb0;margin-bottom:8px;">城市、性别、名字仍由游戏自己随机（标题画面的选项照常生效）。</div>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin-bottom:4px;">家世</div>'
      + '<select id="ocBOrigin" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div style="font-size:12.5px;color:#e4c47d;margin:10px 0 4px;">魔术回路</div>'
      + '<select id="ocBCircuit" style="width:100%;background:#221d2b;color:#eee8dc;border:1px solid rgba(152,201,163,0.35);border-radius:6px;padding:6px 8px;font-size:13px;"></select>'
      + '<div id="ocBHint" style="font-size:11.5px;color:#8e8899;margin-top:8px;line-height:1.5;"></div>'
      + '<div style="display:flex;gap:8px;margin-top:12px;">'
      + '<button id="ocBApply" style="flex:1;background:rgba(152,201,163,0.16);border:1px solid rgba(152,201,163,0.45);color:#bfe6c7;border-radius:6px;padding:7px;font-size:13px;cursor:pointer;">应用</button>'
      + '<button id="ocBClear" style="flex:none;background:rgba(255,120,120,0.12);border:1px solid rgba(255,120,120,0.35);color:#f5b4b4;border-radius:6px;padding:7px 14px;font-size:13px;cursor:pointer;">清除</button>'
      + '</div></div>';

    function render() {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit'), hint = box.querySelector('#ocBHint');
      const pref = getBirthPref() || {};
      if (!os.options.length) {
        os.innerHTML = ORIGIN_LIST.map(o => '<option value="' + o.id + '">' + o.cn + '（回路 ' + o.min + '-' + CIRC_NAME[o.max] + '）</option>').join('');
      }
      if (pref.origin && ORIGIN_LIST.some(o => o.id === pref.origin)) os.value = pref.origin;
      const cur = ORIGIN_LIST.find(o => o.id === os.value) || ORIGIN_LIST[0];
      const opts = ['<option value="">任意</option>'];
      for (let n = cur.min; n <= cur.max; n++) opts.push('<option value="' + n + '">' + n + '（' + CIRC_NAME[n] + ' 级）</option>');
      cs.innerHTML = opts.join('');
      cs.value = (pref.circuit && pref.circuit >= cur.min && pref.circuit <= cur.max) ? String(pref.circuit) : '';
      const on = pref.origin || pref.circuit;
      hint.textContent = on
        ? ('当前：' + cur.cn + ' · 回路 ' + (pref.circuit ? (CIRC_NAME[pref.circuit] + ' 级') : '任意') + '（下次点「降生」生效）')
        : '未设置。选好家世与回路后点「应用」，下次点「降生」时生效。';
      os.onchange = render;
    }

    box.querySelector('#ocBApply').onclick = () => {
      const os = box.querySelector('#ocBOrigin'), cs = box.querySelector('#ocBCircuit');
      setBirthPref({ origin: os.value, circuit: cs.value ? Number(cs.value) : null });
      render();
    };
    box.querySelector('#ocBClear').onclick = () => { setBirthPref(null); render(); };
    box.querySelector('#ocBirthClose').onclick = () => { box.style.display = 'none'; };
    box.onclick = e => { if (e.target === box) box.style.display = 'none'; };

    btn.onclick = () => { render(); box.style.display = 'flex'; };

    document.body.appendChild(btn);
    document.body.appendChild(box);
    render();
  }

  mount();
  let tries = 0;
  (function waitSim() {
    if (typeof Sim !== 'undefined' && Sim.newLife) { installBirthHook(); return; }
    if (++tries < 120) setTimeout(waitSim, 250);
  })();
})();
