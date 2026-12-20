/** Checksums for public identifier formats. Inputs may contain separators. */

export function digitsOnly(value: string) {
  return value.replace(/\D+/g, "");
}

export function alnumUpper(value: string) {
  return value.replace(/[^0-9A-Z]/gi, "").toUpperCase();
}

export function passesLuhn(value: string) {
  const digits = digitsOnly(value);
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

export function passesIbanMod97(value: string) {
  const iban = alnumUpper(value);
  if (iban.length < 15 || iban.length > 34) return false;
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const char of rearranged) {
    const chunk = char >= "A" && char <= "Z" ? String(char.charCodeAt(0) - 55) : char;
    remainder = Number(`${remainder}${chunk}`) % 97;
  }
  return remainder === 1;
}

/** German Steuer-ID: 11 digits, ISO 7064 MOD 11,10 check digit. */
export function passesGermanTaxId(value: string) {
  const digits = digitsOnly(value);
  if (!/^[1-9]\d{10}$/.test(digits)) return false;
  let product = 10;
  for (let index = 0; index < 10; index += 1) {
    let sum = (Number(digits[index]) + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  let check = 11 - product;
  if (check === 10) check = 0;
  return check === Number(digits[10]);
}

/** Swiss AHV-13: 756 + 10 digits, EAN-13 check digit. */
export function passesSwissAhv(value: string) {
  const digits = digitsOnly(value);
  if (!/^756\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    sum += Number(digits[index]) * (index % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10 === Number(digits[12]);
}

/** Austrian SVNR: 10 digits, check digit at position 4, birth date DDMMYY after it. */
export function passesAustrianSvnr(value: string) {
  const digits = digitsOnly(value);
  if (!/^\d{10}$/.test(digits)) return false;
  const weights = [3, 7, 9, 0, 5, 8, 4, 2, 1, 6];
  let sum = 0;
  for (let index = 0; index < 10; index += 1) sum += Number(digits[index]) * weights[index]!;
  const check = sum % 11;
  if (check === 10 || check !== Number(digits[3])) return false;
  const day = Number(digits.slice(4, 6));
  const month = Number(digits.slice(6, 8));
  return day >= 1 && day <= 31 && month >= 1 && month <= 12;
}

/** German Rentenversicherungsnummer: 2 digits area, DDMMYY, letter, 2 digits, check digit. */
export function passesGermanRvnr(value: string) {
  const normalized = alnumUpper(value);
  if (!/^\d{2}(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])\d{2}[A-Z]\d{3}$/.test(normalized)) return false;
  const letter = normalized.charCodeAt(8) - 64;
  const expanded = `${normalized.slice(0, 8)}${String(letter).padStart(2, "0")}${normalized.slice(9, 11)}`;
  const weights = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1];
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const product = Number(expanded[index]) * weights[index]!;
    sum += Math.floor(product / 10) + (product % 10);
  }
  return sum % 10 === Number(normalized[11]);
}
