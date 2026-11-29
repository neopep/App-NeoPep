'use strict';
(() => {
 const current = new URL(location.href);
 const ids = current.searchParams.getAll('produto');
 const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
 if (ids.length !== 1 || !uuid.test(ids[0])) return;
 location.replace('/?produto=' + encodeURIComponent(ids[0].toLowerCase()) + '#loja');
})();
