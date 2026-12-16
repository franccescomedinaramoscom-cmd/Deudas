import test from 'node:test';
import assert from 'node:assert/strict';
import { cardBrand } from '../src/card.js';

test('La marca se sugiere por el prefijo, sin comprobar la longitud ni el dígito de control', () => {
  assert.equal(cardBrand('4242'), 'Visa');
  assert.equal(cardBrand('4242424242424243'), 'Visa');
  assert.equal(cardBrand('5555555555554444'), 'Mastercard');
  assert.equal(cardBrand('123'), null);
});
