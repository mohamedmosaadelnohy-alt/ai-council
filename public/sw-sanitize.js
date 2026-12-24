/* v65-10: تمويه إشعارات الشات الخاص — العنوان والنص ثابتين، وصفر أي تفاصيل.
   الدالة دي بتتنفّذ جوه sw.js (importScripts) وبتتختبر بره بنفس الكود. */
(function (g) {
  /* loaded=false يعني الـSW لسه ما استلمش قائمة الجلسات الخاصة (حالة باردة) →
     fail-closed: نعتبره خاص ونموّه، لأن تسريب إشعار خاص أسوأ بكتير من إشعار عام بنص عام. */
  function isPrivatePush(data, privateIds, loaded) {
    var d = data || {};
    if (d.private === true || d.is_private === true) return true;
    if (d.private === false || d.is_private === false) return false;
    if (loaded !== true) return true;
    if (d.session_id && privateIds && privateIds.length) {
      return privateIds.map(String).indexOf(String(d.session_id)) !== -1;
    }
    return false;
  }
  function sanitizePush(data, privateIds, loaded) {
    var d = data || {};
    if (!isPrivatePush(d, privateIds, loaded)) return d;
    var sid = d.session_id ? String(d.session_id) : '';
    return {
      title: 'المجلس',
      body: 'لديك تحديث جديد',
      url: sid ? ('/session/?id=' + encodeURIComponent(sid) + '&private=1') : '/',
      tag: 'council',
      icon: '/notif-icon-192.png',
      session_id: sid,
      private: true,
      actions: [],
      silent: false
    };
  }
  g.__sanitizePush = sanitizePush;
  g.__isPrivatePush = isPrivatePush;
})(typeof self !== 'undefined' ? self : globalThis);
