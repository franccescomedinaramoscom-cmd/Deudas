import test from 'node:test';
import assert from 'node:assert/strict';
import { cardBrand } from '../src/card.js';

test('Detecta Visa y Mastercard y rechaza números incompletos o con dígito de control incorrecto', () => {
  assert.equal(cardBrand('4242424242424242'), 'Visa');
  assert.equal(cardBrand('5555555555554444'), 'Mastercard');
  for (const number of ['4242', '4242424242424243', '0000000000000000', '555555555555444X']) {
    assert.equal(cardBrand(number), null);
  }
});
