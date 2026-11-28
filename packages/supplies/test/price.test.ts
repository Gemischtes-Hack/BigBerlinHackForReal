import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceFromResults } from '../src/index.ts';

const page = (url: string, content: string) => ({ url, title: 'Shop', content });

test('takes the price written next to the product on a page that names it', () => {
  const found = priceFromResults('Futura Pro 32', 'Deuter', [
    page('https://www.bergfreunde.de/a', 'Versand ab 4,95 €. Deuter Futura Pro 32 Wanderrucksack – jetzt 139,95 € statt 160 €'),
  ]);
  assert.deepEqual(found, { priceEur: 139.95, url: 'https://www.bergfreunde.de/a', title: 'Shop' });
});

test('ignores pages without the product and prices before it or out of range', () => {
  assert.equal(priceFromResults('Futura Pro 32', 'Deuter', [page('https://x.de', 'Osprey Talon 22 für 99 €')]), null);
  assert.equal(priceFromResults('Futura Pro 32', 'Deuter', [page('https://x.de', 'Deuter Futura Pro 32 – Versand 2 €, ab 10.000 € Gesamtwert')]), null);
});

test('reads "€ 129", "129,- €" and thousands separators', () => {
  assert.equal(priceFromResults('Brenta 30', 'VAUDE', [page('https://a.de', 'VAUDE Brenta 30 € 89,90')])?.priceEur, 89.9);
  assert.equal(priceFromResults('Ascent GTX', 'Garmont', [page('https://a.de', 'Garmont Ascent GTX 229,- €')])?.priceEur, 229);
  assert.equal(priceFromResults('Nepal Cube GTX', 'La Sportiva', [page('https://a.de', 'La Sportiva Nepal Cube GTX 1.049,00 €')])?.priceEur, 1049);
});
