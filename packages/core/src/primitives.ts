/**
 * Pure 6-character JSFuck primitive derivation tables.
 *
 * Built strictly from the 6 atomic characters: `[` `]` `(` `)` `!` `+`.
 *
 * Unlike legacy implementations that depend on deprecated Annex B helpers
 * (`escape`, `unescape`, `String.prototype.italics`), this table uses only
 * standard ECMAScript + WHATWG `btoa` + `String.fromCharCode` so every derived
 * expression works identically across Node.js, V8, SpiderMonkey, and JSC in
 * both sloppy and strict ES module mode.
 */

export const JSFUCK_ALPHABET = ['!', '(', ')', '+', '[', ']'] as const;

export const PURE_JSFUCK_REGEX = /^[\[\]()!+]+$/;

/**
 * Branded string guaranteed to contain only the 6 JSFuck characters `[]()!+`.
 */
export type PureJSFuckCode = string & { readonly __brand: 'PureJSFuckCode' };

/**
 * Verifies that `input` is non-empty and consists strictly of `[]()!+`.
 */
export function isPureJSFuck(input: string): input is PureJSFuckCode {
  return input.length > 0 && PURE_JSFUCK_REGEX.test(input);
}

/**
 * Atomic JS values producible directly from `[]()!+`.
 */
export const SIMPLE = {
  false: '![]',
  true: '!![]',
  undefined: '[][[]]',
  NaN: '(+[![]])',
  Infinity:
    '(+(+!+[]+(!+[]+[])[!+[]+!+[]+!+[]]+[+!+[]]+[+[]]+[+[]]+[+[]])+[])',
} as const satisfies Record<string, string>;

/**
 * Encodes a non-negative integer using only `[]()!+`.
 *
 * Every returned expression is wrapped in parentheses so concatenating with `+`
 * can never accidentally form the `++` increment token.
 */
export function encodeNumber(value: number): string {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`Expected non-negative integer, received ${value}`);
  }
  if (value === 0) {
    return '(+[])';
  }
  if (value === 1) {
    return '(+!+[])';
  }
  if (value < 10) {
    return `(${Array.from({ length: value }, () => '!+[]').join('+')})`;
  }
  const digits = String(value).split('');
  const parts = digits.map((digit, index) => {
    const encodedDigit = encodeIndex(Number(digit));
    return index === 0 ? encodedDigit : `[${encodedDigit}]`;
  });
  return `(+(${parts.join('+')}))`;
}

/**
 * Encodes a non-negative integer as a bare expression suitable for bracket
 * indexing (`expr[index]`), where a leading `+` cannot collide with an outer `+`.
 */
function encodeIndex(index: number): string {
  if (index === 0) {
    return '+[]';
  }
  if (index === 1) {
    return '+!+[]';
  }
  if (index < 10) {
    return Array.from({ length: index }, () => '!+[]').join('+');
  }
  const digits = String(index).split('');
  const parts = digits.map((digit, i) => {
    const encodedDigit = encodeIndex(Number(digit));
    return i === 0 ? encodedDigit : `[${encodedDigit}]`;
  });
  return `+(${parts.join('+')})`;
}

/**
 * Builds the complete pure-JSFuck mapping table for strings, constructors,
 * and common ASCII characters.
 *
 * Every entry in the returned map is guaranteed to be a valid 6-char JSFuck
 * expression evaluating to a string containing that exact character.
 */
export interface PrimitiveTable {
  readonly simple: Readonly<Record<string, string>>;
  readonly constructors: Readonly<Record<string, string>>;
  readonly chars: Readonly<Record<string, string>>;
  readonly fnConstructor: string;
  readonly stringFromCharCode: string;
  encodeBasicString(text: string): string;
}

function buildPrimitiveTable(): PrimitiveTable {
  const chars: Record<string, string> = {};

  const setChar = (ch: string, expr: string): void => {
    if (!(ch in chars)) {
      chars[ch] = expr;
    }
  };

  // --- Tier 1: Digits 0..9 as strings ---
  for (let d = 0; d <= 9; d++) {
    setChar(String(d), `(${encodeNumber(d)}+[])`);
  }

  // --- Tier 2: Letters from "false", "true", "undefined", "NaN", "Infinity" ---
  // "false" = (![]+[])
  setChar('f', `(${SIMPLE.false}+[])[${encodeIndex(0)}]`);
  setChar('a', `(${SIMPLE.false}+[])[${encodeIndex(1)}]`);
  setChar('l', `(${SIMPLE.false}+[])[${encodeIndex(2)}]`);
  setChar('s', `(${SIMPLE.false}+[])[${encodeIndex(3)}]`);
  setChar('e', `(${SIMPLE.false}+[])[${encodeIndex(4)}]`);

  // "true" = (!![]+[])
  setChar('t', `(${SIMPLE.true}+[])[${encodeIndex(0)}]`);
  setChar('r', `(${SIMPLE.true}+[])[${encodeIndex(1)}]`);
  setChar('u', `(${SIMPLE.true}+[])[${encodeIndex(2)}]`);

  // "undefined" = ([][[]]+[])
  setChar('n', `(${SIMPLE.undefined}+[])[${encodeIndex(1)}]`);
  setChar('d', `(${SIMPLE.undefined}+[])[${encodeIndex(2)}]`);
  setChar('i', `(${SIMPLE.undefined}+[])[${encodeIndex(5)}]`);

  // "NaN" = (+[![]]+[])
  setChar('N', `(${SIMPLE.NaN}+[])[${encodeIndex(0)}]`);

  // "Infinity"
  setChar('I', `${SIMPLE.Infinity}[${encodeIndex(0)}]`);
  setChar('y', `${SIMPLE.Infinity}[${encodeIndex(7)}]`);

  const str = (text: string): string =>
    text
      .split('')
      .map((c) => {
        const mapped = chars[c];
        if (!mapped) {
          throw new Error(`Bootstrap ordering bug: character "${c}" not yet mapped`);
        }
        return mapped;
      })
      .join('+');

  // --- Tier 3: "[object Array Iterator]" via []["entries"]()+[] ---
  // Note: "entries" only uses e,n,t,r,i,s (all in Tier 2).
  const arrayIteratorStr = `([][${str('entries')}]()+[])`;
  // "[object Array Iterator]"
  //  01234567890123456789012
  setChar('[', `${arrayIteratorStr}[${encodeIndex(0)}]`);
  setChar('o', `${arrayIteratorStr}[${encodeIndex(1)}]`);
  setChar('b', `${arrayIteratorStr}[${encodeIndex(2)}]`);
  setChar('j', `${arrayIteratorStr}[${encodeIndex(3)}]`);
  setChar('c', `${arrayIteratorStr}[${encodeIndex(5)}]`);
  setChar(' ', `${arrayIteratorStr}[${encodeIndex(7)}]`);
  setChar('A', `${arrayIteratorStr}[${encodeIndex(8)}]`);
  setChar(']', `${arrayIteratorStr}[${encodeIndex(22)}]`);

  // --- Tier 4: "function flat() {" via []["flat"]+[] ---
  // Standardized ES2019 prefix: "function flat() {" (indices 0..16 are engine-invariant)
  const flatFnStr = `([][${str('flat')}]+[])`;
  setChar('(', `${flatFnStr}[${encodeIndex(13)}]`);
  setChar(')', `${flatFnStr}[${encodeIndex(14)}]`);
  setChar('{', `${flatFnStr}[${encodeIndex(16)}]`);

  // --- Tier 5: Native Constructors ---
  const constructorKey = str('constructor');
  const constructors = {
    Array: `[][${constructorKey}]`,
    Number: `(+[])[${constructorKey}]`,
    String: `([]+[])[${constructorKey}]`,
    Boolean: `(![]+[])[${constructorKey}]`, // Wait: (![])["constructor"] is Boolean, (![]+[]) is String!
    Function: `[][${str('flat')}][${constructorKey}]`,
  };
  // Correct Boolean constructor (no +[]):
  constructors.Boolean = `(![] )[${constructorKey}]`.replace(' ', '');

  // "function Number()" -> index 11 is 'm'
  setChar('m', `(${constructors.Number}+[])[${encodeIndex(11)}]`);
  // "function String()" -> index 9 is 'S', index 14 is 'g'
  setChar('S', `(${constructors.String}+[])[${encodeIndex(9)}]`);
  setChar('g', `(${constructors.String}+[])[${encodeIndex(14)}]`);
  // "function Boolean()" -> index 9 is 'B'
  setChar('B', `(${constructors.Boolean}+[])[${encodeIndex(9)}]`);
  // "function Function()" -> index 9 is 'F'
  setChar('F', `(${constructors.Function}+[])[${encodeIndex(9)}]`);

  // --- Tier 6: Remaining lowercase a..z via Number.prototype.toString(radix) ---
  // Now we have "toString" (t,o,S,t,r,i,n,g)!
  const toStringKey = str('toString');
  for (let code = 10; code <= 35; code++) {
    const ch = code.toString(36);
    if (!(ch in chars)) {
      const radix = code + 1;
      setChar(ch, `(${encodeNumber(code)})[${toStringKey}](${encodeNumber(radix)})`);
    }
  }

  // --- Tier 7: Numeric & array punctuation without any deprecated APIs ---
  // "," from [[]].concat([[]])+[]
  setChar(',', `([[]][${str('concat')}]([[]])+[])`);

  // "1.1e+21" = +(11e20)+[] => index 1 is '.', index 4 is '+'
  const sciPlus = `(+(${encodeNumber(11)}+${chars['e']!}+${encodeNumber(20)})+[])`;
  setChar('.', `${sciPlus}[${encodeIndex(1)}]`);
  setChar('+', `${sciPlus}[${encodeIndex(4)}]`);

  // "1e-7" = +(".0000001")+[] => index 2 is '-'
  const sciMinus = `(+(${chars['.']!}+${chars['0']!}+${chars['0']!}+${chars['0']!}+${chars['0']!}+${chars['0']!}+${chars['0']!}+${chars['1']!})+[])`;
  setChar('-', `${sciMinus}[${encodeIndex(2)}]`);

  // --- Tier 8: `btoa` for standard uppercase letters (M, C, =, D, U, T, etc.) ---
  // Function("return btoa")() is standard in all browsers & Node.js >= 16.
  const btoaFn = `${constructors.Function}(${str('return btoa')})()`;

  // btoa("0 ") === "MCA=" -> M(0), C(1), A(2), =(3)
  const btoa0Space = `${btoaFn}(${str('0 ')})`;
  setChar('M', `${btoa0Space}[${encodeIndex(0)}]`);
  setChar('C', `${btoa0Space}[${encodeIndex(1)}]`);
  setChar('=', `${btoa0Space}[${encodeIndex(3)}]`);

  // btoa("00") === "MDA=" -> D(1)
  setChar('D', `${btoaFn}(${str('00')})[${encodeIndex(1)}]`);
  // btoa("01") === "MDE=" -> E(2)
  setChar('E', `${btoaFn}(${str('01')})[${encodeIndex(2)}]`);
  // btoa("false") === "ZmFsc2U=" -> Z(0), U(6)
  const btoaFalse = `${btoaFn}(${str('false')})`;
  setChar('Z', `${btoaFalse}[${encodeIndex(0)}]`);
  setChar('U', `${btoaFalse}[${encodeIndex(6)}]`);
  // btoa("true0") === "dHJ1ZTA=" -> H(1), J(2), T(5)
  const btoaTrue0 = `${btoaFn}(${str('true0')})`;
  setChar('H', `${btoaTrue0}[${encodeIndex(1)}]`);
  setChar('J', `${btoaTrue0}[${encodeIndex(2)}]`);
  setChar('T', `${btoaTrue0}[${encodeIndex(5)}]`);
  // btoa("undefined") === "dW5kZWZpbmVk" -> W(1), V(10)
  const btoaUndef = `${btoaFn}(${str('undefined')})`;
  setChar('W', `${btoaUndef}[${encodeIndex(1)}]`);
  setChar('V', `${btoaUndef}[${encodeIndex(10)}]`);
  // btoa("0a") === "MGE=" -> G(1)
  setChar('G', `${btoaFn}(${str('0a')})[${encodeIndex(1)}]`);
  // btoa("1") === "MQ==" -> Q(1)
  setChar('Q', `${btoaFn}(${str('1')})[${encodeIndex(1)}]`);
  // btoa("a") === "YQ==" -> Y(0)
  setChar('Y', `${btoaFn}(${str('a')})[${encodeIndex(0)}]`);
  // btoa(" ") === "IA==" -> already have I, A
  // btoa("0000") === ... wait: let's derive String.fromCharCode right now!

  // --- Tier 9: Universal `String.fromCharCode` ---
  // "fromCharCode" uses f,r,o,m,C,h,a,r,C,o,d,e — ALL already mapped!
  const stringFromCharCode = `${constructors.String}[${str('fromCharCode')}]`;

  // Derive remaining common symbols via String.fromCharCode(code)
  // (100% engine-independent, zero Annex B or whitespace assumptions)
  const extraAscii = [
    '}', ';', ':', '?', '<', '>', '&', '|', '^', '~', '!', '"', "'", '`',
    '/', '\\', '*', '%', '$', '@', '#', '_', '\n', '\r', '\t',
    'K', 'L', 'O', 'P', 'R', 'X',
  ];
  for (const ch of extraAscii) {
    if (!(ch in chars)) {
      setChar(ch, `${stringFromCharCode}(${encodeNumber(ch.charCodeAt(0))})`);
    }
  }

  return {
    simple: SIMPLE,
    constructors,
    chars,
    fnConstructor: constructors.Function,
    stringFromCharCode,
    encodeBasicString: str,
  };
}

let cachedTable: PrimitiveTable | undefined;

export function getPrimitiveTable(): PrimitiveTable {
  cachedTable ??= buildPrimitiveTable();
  return cachedTable;
}
