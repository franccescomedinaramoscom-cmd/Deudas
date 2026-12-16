// El número solo se procesa en el navegador.
export function cardBrand(number) {
  const prefix = Number(number.slice(0, 4));
  return number.startsWith('4') ? 'Visa' :
    (prefix >= 5100 && prefix <= 5599) || (prefix >= 2221 && prefix <= 2720) ? 'Mastercard' : null;
}
