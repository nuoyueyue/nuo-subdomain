/* 启动兜底：前端资源加载失败 / 服务未启动时，骨架屏不会永远停在「正在载入」 */
(function () {
  var booted = false;
  window.__subhubBooted = function () { booted = true; };

  function showError(detail) {
    if (booted) return;
    var view = document.getElementById('view');
    if (!view || !view.querySelector('.boot')) return;
    view.innerHTML =
      '<div style="max-width:520px;margin:12vh auto 0;padding:28px 30px;border:1px solid rgba(255,255,255,.12);border-radius:14px;background:#11161f;color:#e8ecf4;font:14px/1.7 -apple-system,BlinkMacSystemFont,\'Segoe UI\',\'PingFang SC\',sans-serif">' +
        '<div style="font-size:15px;font-weight:600;margin-bottom:8px">前端资源没有加载成功</div>' +
        '<div style="color:#98a2b8;font-size:13px">页面骨架已就绪，但 <code style="color:#8aa4ff">/assets/app.js</code> 没能执行。常见原因：服务未启动、端口不对、反向代理没有转发静态资源。</div>' +
        (detail ? '<div style="margin-top:10px;color:#f2a6a6;font-size:12px;word-break:break-all">' + detail + '</div>' : '') +
        '<div style="margin-top:14px;color:#98a2b8;font-size:12.5px">请在终端确认：<code style="color:#8aa4ff">node server/index.js</code> 正在运行，且访问的地址与 <code style="color:#8aa4ff">PORT</code> 一致。</div>' +
        '<button type="button" id="boot-reload" style="margin-top:18px;padding:9px 18px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:#6b8cff;color:#0a0e16;font-weight:600;font-size:13px;cursor:pointer">重新载入</button>' +
      '</div>';
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.id === 'boot-reload') location.reload();
  });

  window.addEventListener('error', function (e) {
    if (e && e.target && e.target.tagName === 'SCRIPT') {
      showError('加载失败：' + (e.target.src || '(内联脚本)'));
    }
  }, true);

  setTimeout(function () { showError(''); }, 6000);
})();
