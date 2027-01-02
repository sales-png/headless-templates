// A small stand-in for www.wixapis.com: just the endpoints this template calls.
// Requests it does not know are answered with 501 and logged as UNHANDLED.
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';

const [, , keyFile, certFile] = process.argv;
const port = Number(process.env.MOCK_WIX_PORT || 4443);
const ORIGIN = 'https://www.wixapis.com';

const usd = (value) => ({ value, currency: 'USD' });
const service = (n, name, category, price, minutes, options) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  type: 'APPOINTMENT',
  name,
  tagLine: `${name} tag line`,
  description: `${name} description`,
  hidden: false,
  category: { id: `cat-${category.toLowerCase()}`, name: category },
  mainSlug: { name: name.toLowerCase().replaceAll(' ', '-') },
  media: { items: [] },
  payment: { rateType: 'FIXED', fixed: { price: usd(price) }, options },
  schedule: {
    id: `10000000-0000-4000-8000-00000000000${n}`,
    availabilityConstraints: { sessionDurations: [minutes] },
  },
});
const services = [
  service(1, 'Intro Session', 'Coaching', '50', 30, { online: true }),
  service(2, 'Deep Dive', 'Coaching', '120', 90, { online: true, inPerson: true }),
  service(3, 'Group Workshop', 'Events', '25', 60, { inPerson: true }),
  service(4, 'Members Hour', 'Events', '80', 60, { pricingPlan: true }),
];
const plan = (n, name, price, pricing) => ({
  id: `20000000-0000-4000-8000-00000000000${n}`,
  name,
  description: `${name} description`,
  public: true,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  perks: { values: ['Priority booking', 'Email support'] },
  pricing: { price: usd(price), ...pricing },
});
const plans = [
  plan(1, 'Starter', '49', { singlePaymentForDuration: { count: 1, unit: 'MONTH' } }),
  plan(2, 'Pro', '99', { subscription: { cycleDuration: { count: 1, unit: 'MONTH' }, cycleCount: 0 } }),
];
const member = {
  id: '30000000-0000-4000-8000-000000000001',
  loginEmail: 'member@example.com',
  status: 'APPROVED',
  profile: { nickname: 'Mock Member', slug: 'mock-member' },
  contact: { firstName: 'Mock', lastName: 'Member', emails: ['member@example.com'], phones: [] },
};

// Applies the two filter shapes the SDK sends: {field: value} and {field: {$in|$eq}}.
const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
const query = (items, { filter = {}, paging = {} } = {}) =>
  items
    .filter((item) =>
      Object.entries(filter).every(([field, want]) => {
        const have = get(item, field);
        if (want?.$in) return want.$in.includes(have);
        return have === (want?.$eq ?? want);
      })
    )
    .slice(0, paging.limit ?? 100);

// Future weekday slots at 09:00, 11:00 and 14:00 UTC; the 11:00 one is full.
const availability = ({ query: { filter }, slotsPerDay = 3 }) => {
  const serviceId = filter.serviceId[0];
  const { schedule } = services.find(({ id }) => id === serviceId);
  const entries = [];
  const day = new Date(filter.startDate);
  day.setUTCHours(0, 0, 0, 0);
  for (; day <= new Date(filter.endDate); day.setUTCDate(day.getUTCDate() + 1)) {
    if ([0, 6].includes(day.getUTCDay())) continue;
    const slots = [9, 11, 14]
      .map((hour) => new Date(day.getTime() + hour * 3600e3))
      .filter((d) => d > new Date() && d >= new Date(filter.startDate) && d <= new Date(filter.endDate))
      .slice(0, slotsPerDay);
    for (const start of slots) {
      const full = start.getUTCHours() === 11;
      entries.push({
        slot: {
          sessionId: `session-${start.getTime()}`,
          serviceId,
          scheduleId: schedule.id,
          startDate: start.toISOString(),
          endDate: new Date(
            start.getTime() + schedule.availabilityConstraints.sessionDurations[0] * 60e3
          ).toISOString(),
          timezone: 'UTC',
          resource: { id: 'staff-1', name: 'Allan Johnson' },
          location: { id: 'loc-1', name: 'Main Office', locationType: 'OWNER_BUSINESS' },
        },
        bookable: !full,
        totalSpots: 1,
        openSpots: full ? 0 : 1,
        bookingPolicyViolations: { tooEarlyToBook: false, tooLateToBook: false, bookOnlineDisabled: false },
      });
    }
  }
  return { availabilityEntries: entries };
};

// Checkout and login are Wix-hosted pages; redirect-session returns their URL.
const redirectSession = (body) => {
  const target = new URL(ORIGIN);
  if (body.auth?.authRequest) {
    const { redirectUri, state } = body.auth.authRequest;
    target.pathname = '/mock/login';
    target.searchParams.set('redirectUri', redirectUri);
    target.searchParams.set('state', state);
  } else if (body.logout) {
    target.pathname = '/mock/logout';
    target.searchParams.set('returnTo', body.callbacks?.postFlowUrl ?? body.logout.postFlowUrl ?? '/');
  } else {
    target.pathname = body.paidPlansCheckout ? '/mock/plan-checkout' : '/mock/booking-checkout';
    target.searchParams.set('request', JSON.stringify(body));
  }
  return {
    redirectSession: {
      id: 'mock-redirect',
      fullUrl: target.href,
      urlDetails: { endpoint: target.origin + target.pathname },
      sessionToken: 'mock-session',
    },
  };
};
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const checkoutPage = (title) => (url) => ({
  html: `<title>Mock Wix checkout</title><div id="SITE_CONTAINER"><h1>${title}</h1><pre>${escape(
    JSON.stringify(JSON.parse(url.searchParams.get('request')), null, 2)
  )}</pre></div>`,
});

const inDays = (days) => new Date(Date.now() + days * 864e5).toISOString();
const bookings = [
  { days: 7, name: 'Intro Session', status: 'CONFIRMED' },
  { days: -7, name: 'Deep Dive', status: 'CONFIRMED' },
].map(({ days, name, status }, i) => ({
  booking: {
    id: `40000000-0000-4000-8000-00000000000${i}`,
    revision: '1',
    status,
    startDate: inDays(days),
    endDate: inDays(days + 0.02),
    bookedEntity: { title: name, slot: { serviceId: services.find((s) => s.name === name).id } },
  },
  allowedActions: { cancel: days > 0, reschedule: days > 0 },
}));
const upcoming = ({ query: { filter } }) => !!filter.startDate?.$gte;

const routes = {
  'POST /_api/bookings/v2/services/query': (_url, body) => {
    const found = query(services, body.query);
    return { services: found, pagingMetadata: { count: found.length, offset: 0, total: found.length } };
  },
  'POST /availability-calendar/v1/availability/query': (_url, body) => availability(body),
  'POST /pricing-plans/v2/plans/public/query': (_url, body) => {
    const found = query(plans, body.query);
    return { plans: found, pagingMetadata: { count: found.length, offset: 0, total: found.length } };
  },
  'POST /_api/redirects-api/v1/redirect-session': (_url, body) => redirectSession(body),
  'GET /members/v1/members/my': () => ({ member }),
  'GET /pricing-plans/v2/member/orders': () => ({
    orders: [
      { id: '50000000-0000-4000-8000-000000000001', planName: 'Pro', status: 'ACTIVE', startDate: inDays(-10) },
    ],
  }),
  'POST /_api/bookings-reader/v2/extended-bookings/query': (_url, body) => ({
    extendedBookings: bookings.filter(
      ({ booking }) => upcoming(body) === new Date(booking.startDate) > new Date()
    ),
  }),
  'POST /oauth2/token': (_url, body) => ({
    access_token: 'mock-access',
    refresh_token: body.code ? 'mock-member-refresh' : 'mock-visitor-refresh',
    expires_in: 14400,
    token_type: 'bearer',
  }),
  'GET /mock/login': (url) => {
    const back = new URL(url.searchParams.get('redirectUri'));
    back.searchParams.set('code', 'mock-code');
    back.searchParams.set('state', url.searchParams.get('state'));
    return { location: back.href };
  },
  'GET /mock/logout': (url) => ({ location: url.searchParams.get('returnTo') }),
  'GET /mock/booking-checkout': checkoutPage('Booking Details'),
  'GET /mock/plan-checkout': checkoutPage('Order summary'),
};

createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, async (req, res) => {
  const url = new URL(req.url, ORIGIN);
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  let raw = '';
  for await (const chunk of req) raw += chunk;
  const route = `${req.method} ${url.pathname}`;
  const send = (status, type, text) => res.writeHead(status, { 'Content-Type': type }).end(text);
  try {
    const result = routes[route]?.(url, raw ? JSON.parse(raw) : {});
    console.log(`${result ? 'ok' : 'UNHANDLED'} ${route}${url.search.slice(0, 300)} ${raw.slice(0, 500)}`);
    if (!result) return send(501, 'application/json', JSON.stringify({ message: `mock: no route ${route}` }));
    if (result.location) return res.writeHead(302, { Location: result.location }).end();
    if (result.html) return send(200, 'text/html', result.html);
    return send(200, 'application/json', JSON.stringify(result));
  } catch (error) {
    console.log(`FAILED ${route} ${raw.slice(0, 500)}\n${error.stack}`);
    return send(500, 'application/json', JSON.stringify({ message: String(error) }));
  }
}).listen(port, '127.0.0.1', () => console.log(`mock Wix on https://127.0.0.1:${port}`));
