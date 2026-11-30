'use strict';
(() => {
  const current = new URL(location.href);
  const orders = current.searchParams.getAll('order');
  const destination = new URL('./', current);
  const validOrder = orders.length === 1 &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(orders[0]);

  if (validOrder) destination.searchParams.set('order', orders[0]);
  else destination.searchParams.set('meus_pedidos', '1');

  document.querySelector('[data-return-link]').href = destination.href;
  location.replace(destination.href);
})();
