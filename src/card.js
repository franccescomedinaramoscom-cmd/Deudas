// El número solo se procesa en el navegador.
export function cardBrand(number) {
  if (!/^\d{16}$/.test(number)) return null;
  const prefix = Number(number.slice(0, 4));
  const brand = number.startsWith('4') ? 'Visa' :
    (prefix >= 5100 && prefix <= 5599) || (prefix >= 2221 && prefix <= 2720) ? 'Mastercard' : null;
  const checksum = [...number].reduce((sum, digit, index) => {
    const value = Number(digit) * (index % 2 ? 1 : 2);
    return sum + (value > 9 ? value - 9 : value);
  }, 0);
  return checksum % 10 === 0 ? brand : null;
}
