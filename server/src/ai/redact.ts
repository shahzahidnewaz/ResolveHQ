export const REDACTED = '[redacted]';

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const PHONE_PATTERN =
  /(?:\+\d{1,3}[\s.-])?(?:\(\d{2,4}\)[\s.-])?\d{3,5}[\s.-]\d{3,6}(?:[\s.-]\d{2,4})?(?:\s?ext\.?\s?\d{1,6})?\b/g;

const CARD_PATTERN = /\b(?:\d[ -]?){12,18}\d\b/g;

const ORDER_PATTERN =
  /\b(?:order|ref|invoice|ticket|txn|transaction|receipt|payment|promo|coupon|discount|booking)(?:\s+(?:number|no\.?|id|ref|code))?(?:\s+(?:is|was|was\s+placed\s+on|placed\s+on))?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{5,})\b/gi;

const STUDENT_ID_PATTERN = /\b[A-Z]{0,4}\d{7,}\b/g;

const IBAN_PATTERN = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g;

const IPV4_PATTERN = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

const POSTCODE_UK_PATTERN = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/g;

const LONG_DIGIT_RUN = /\b\d{7,}\b/g;

const GREETING_NAME =
  /\b(?:hi|hey|hello|dear|thanks|thank you|regards|best regards|kind regards|sincerely|cheers|best)\b[,\s]+([A-Z][a-z]{1,20})/gi;

const KNOWN_TITLES =
  /\b(?:mr|mrs|ms|miss|dr|prof|professor|sir|madam)\.?\s+([A-Z][a-z]{1,20})/gi;

const PII_PATTERNS = [
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  /\b(?:order|ref|invoice|ticket|txn|transaction|receipt|payment|promo|coupon|discount|booking)(?:\s+(?:number|no\.?|id|ref|code))?(?:\s+(?:is|was|was\s+placed\s+on|placed\s+on))?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{5,})\b/i,
  /\b(?:\d[ -]?){12,18}\d\b/,
  /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/,
  /\b[A-Z]{0,4}\d{7,}\b/,
  /(?:\+\d{1,3}[\s.-])?(?:\(\d{2,4}\)[\s.-])?\d{3,5}[\s.-]\d{3,6}(?:[\s.-]\d{2,4})?\b/,
];

export type RedactionOptions = {
  studentName?: string | null;
  studentEmail?: string | null;
  extraNames?: string[];
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');

  if (at < 0) {
    return REDACTED;
  }

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);

  const visibleLocal = local.slice(0, 1);
  const visibleDomain = domain.slice(0, 1);

  return `${visibleLocal}${REDACTED}@${visibleDomain}${REDACTED}`;
}

function redactNames(text: string, names: string[]): string {
  let output = text;

  for (const name of names) {
    const trimmed = name.trim();

    if (trimmed.length < 2) continue;

    const pattern = new RegExp(`\\b${escapeRegExp(trimmed)}\\b`, 'gi');
    output = output.replace(pattern, REDACTED);
  }

  return output;
}

function redactGreetingNames(text: string): string {
  return text
    .replace(GREETING_NAME, (match, name: string) => match.replace(name, REDACTED))
    .replace(KNOWN_TITLES, (match, name: string) => match.replace(name, REDACTED));
}

function redactOrderNumbers(text: string): string {
  return text.replace(
    ORDER_PATTERN,
    (match, identifier: string) => match.replace(identifier, REDACTED),
  );
}

export function redactPii(
  text: string,
  options: RedactionOptions = {},
): string {
  const explicitNames = [
    ...(options.studentName ? [options.studentName] : []),
    ...(options.extraNames ?? []),
  ];

  let output = text;

  if (options.studentEmail) {
    output = output.replace(
      new RegExp(escapeRegExp(options.studentEmail), 'gi'),
      maskEmail(options.studentEmail),
    );
  }

  output = redactNames(output, explicitNames);
  output = output.replace(EMAIL_PATTERN, (email) => maskEmail(email));
  output = redactOrderNumbers(output);
  output = output.replace(IBAN_PATTERN, REDACTED);
  output = output.replace(STUDENT_ID_PATTERN, REDACTED);
  output = output.replace(CARD_PATTERN, REDACTED);
  output = output.replace(PHONE_PATTERN, REDACTED);
  output = output.replace(IPV4_PATTERN, REDACTED);
  output = output.replace(POSTCODE_UK_PATTERN, REDACTED);
  output = output.replace(LONG_DIGIT_RUN, REDACTED);
  output = redactGreetingNames(output);

  return output;
}

export function containsPii(text: string): boolean {
  return PII_PATTERNS.some((pattern) => pattern.test(text));
}
