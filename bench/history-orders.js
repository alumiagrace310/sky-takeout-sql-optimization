import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || '20s',
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:18080';
const TOKEN = __ENV.TOKEN;

export default function () {
  const res = http.get(
    `${BASE}/user/order/historyOrders?page=1&pageSize=10`,
    { headers: { authentication: TOKEN } }
  );
  check(res, {
    'http 200': (r) => r.status === 200,
    'business code 1': (r) => {
      try { return r.json('code') === 1; } catch (e) { return false; }
    },
  });
}
