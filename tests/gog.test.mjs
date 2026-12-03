import test from 'node:test';
import assert from 'node:assert/strict';
import { readGogOffers } from '../src/gog.mjs';

const now = new Date('2026-12-03T09:00:00Z');
const page = 'https://sections.gog.com/v1/pages/2f';
const region = '?countryCode=US&locale=en-US&currencyCode=USD';
const banner = { sectionType: 'GIVEAWAY_SECTION', sectionId: 'holiday-game', visibilityControl: 'ALL', isPersonalized: false };
const baseline = {
  id: '123', productType: 'game', title: 'Winter Game', slug: 'winter_game',
  price: { baseMoney: { currency: 'USD', amount: '14.99' }, finalMoney: { currency: 'USD', amount: '14.99' } },
  coverHorizontal: 'https://images.gog-statics.com/cover.jpg', tags: [{ name: 'Adventure', slug: 'adventure' }]
};

function check({ sections = [banner], product = {}, endDate = '2026-12-05T16:00:59.000+02:00', info = {}, time = now } = {}) {
  const fetcher = async url => {
    if (url === page + region) return Response.json({ config: { pageUrl: '/' }, sections });
    if (url === page + '/sections/holiday-game' + region) {
      return Response.json({ properties: { product: { ...baseline, ...product }, endDate } });
    }
    if (url === 'https://api.gog.com/products/123?locale=en-US&expand=description') {
      return Response.json({ id: 123, slug: 'winter_game', is_installable: true, game_type: 'game',
        description: { lead: 'Explore an icebound city in a point-and-click adventure.' }, ...info });
    }
    throw new Error('Unexpected GOG request: ' + url);
  };
  return readGogOffers({ now: time, fetcher });
}

test('a US GOG giveaway banner grants the normally paid base game even when its cart price stays positive', async () => {
  const [offer] = await check();
  assert.equal(offer.category, 'keep');
  assert.equal(offer.productId, '123');
  assert.equal(offer.store, 'gog');
  assert.equal(offer.startEvidence, 'first-verified');
  assert.equal(offer.end, '2026-12-05T14:00:59.000Z');
  assert.equal(offer.verifiedAt, now.toISOString());
  assert.equal(offer.originalPrice, '$14.99');
  assert.equal(offer.storeUrl, 'https://www.gog.com/en/game/winter_game');
  assert.equal(offer.claimUrl, 'https://www.gog.com/en/#giveaway');
  assert.match(offer.claimInstructions, /marketing/);
  const [next] = await check({ time: new Date('2026-12-04T09:00:00Z') });
  assert.equal(next.id, offer.id);
});

test('GOG filters personalized campaigns, products that are normally free, DLC and expired banners', async () => {
  assert.deepEqual(await check({ sections: [{ sectionType: 'NEWS_SECTION' }] }), []);
  assert.deepEqual(await check({ sections: [{ ...banner, visibilityControl: 'MEMBERS' }] }), []);
  assert.deepEqual(await check({ sections: [{ ...banner, isPersonalized: true }] }), []);
  assert.deepEqual(await check({ product: { price: { baseMoney: { amount: '0.00', currency: 'USD' } } } }), []);
  assert.deepEqual(await check({ product: { productType: 'dlc' } }), []);
  assert.deepEqual(await check({ info: { game_type: 'pack' } }), []);
  assert.deepEqual(await check({ time: new Date('2026-12-05T14:00:59Z') }), []);
});

test('missing or contradictory GOG evidence produces a failed check instead of clearing the catalogue', async () => {
  await assert.rejects(readGogOffers({ fetcher: async () => new Response(null, { status: 503 }) }), /503/);
  await assert.rejects(check({ sections: [] }), /sections unavailable/);
  await assert.rejects(check({ sections: [{ sectionType: 'GIVEAWAY_SECTION' }] }), /audience/);
  await assert.rejects(check({ endDate: '2026-12-05' }), /deadline/);
  await assert.rejects(check({ product: { price: {} } }), /base price/);
  await assert.rejects(check({ info: { id: 98 } }), /does not match/);
});
