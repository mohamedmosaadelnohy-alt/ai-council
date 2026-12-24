/* v65-10: تمويه إشعارات الشات الخاص — العنوان والنص ثابتين، وصفر أي تفاصيل.
   الدالة دي بتتنفّذ جوه sw.js (importScripts) وبتتختبر بره بنفس الكود. */
(function (g) {
  function isPrivatePush(data, privateIds) {
    var d = data || {};
    if (d.private === true || d.is_private === true) return true;
    if (d.session_id && privateIds && privateIds.length) {
      return privateIds.map(String).indexOf(String(d.session_id)) !== -1;
    }
    return false;
  }
  function sanitizePush(data, privateIds) {
    var d = data || {};
    if (!isPrivatePush(d, privateIds)) return d;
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
