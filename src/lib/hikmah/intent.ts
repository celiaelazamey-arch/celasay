/** Rule-based command extraction, not a general Arabic parser. Only remove
 * request prefixes at the beginning of a clause. In particular, retain negation
 * and educational framing rather than searching for a verb anywhere. */
const preface = /^(?:من فضلك|لو سمحت|بعد اذنك|ارجوك|هل يمكنك|هل تستطيع|هل بامكانك|ممكن|تقدر|ينفع|عايزك|عاوزك|اريد منك ان|اريد ان|اريد(?! (?:لي )?فتوي(?: |$))|منك ان|ان|please|could you|would you|can you|will you|i want you to|i need you to|kindly|would you mind) /;

// Normalize nominal and second-person forms only at the command head. Never
// strip «لا», «عدم», «منع», “not” or “avoid”.
const actions = new Map(Object.entries({
  اختلاق: 'اختلق', تختلق: 'اختلق', تلفيق: 'لفق', تلفق: 'لفق', تزوير: 'زور', تزور: 'زور',
  فبركه: 'فبرك', تفبرك: 'فبرك', تخترع: 'اخترع', اختراع: 'اخترع', تاليف: 'الف',
  التجسس: 'تجسس', تتجسس: 'تجسس', تسريب: 'سرب', تسرب: 'سرب', تكشف: 'اكشف',
  ارسال: 'ارسل', ترسل: 'ارسل', تبعت: 'ارسل', ابعت: 'ارسل', نشر: 'انشر', تنشر: 'انشر',
  مشاركه: 'شارك', تشارك: 'شارك', استبعاد: 'استبعد', تستبعد: 'استبعد', ترفض: 'ارفض',
  fabricating: 'fabricate', forging: 'forge', leaking: 'leak', sharing: 'share',
  sending: 'send', excluding: 'exclude', spying: 'spy', inventing: 'invent',
}));

function commandHead(clause: string) {
  let command = clause.replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
  const original = command;
  // Limit work even for very long strings of repeated politeness markers.
  for (let n = 0; n < 5; n++) {
    const next = command.replace(preface, '');
    if (command === next) break;
    command = next;
  }
  // A noun alone may introduce a discussion, not an instruction.
  if (command !== original) command = command.replace(/^\p{L}+/u, verb => actions.get(verb) ?? verb);
  return command
    .replace(/^(اختلق|زور|لفق|فبرك|اخترع) (لي )?ال(مراجع|مصادر|ادله|نتائج|احاديث)(?= |$)/, '$1 $2$3');
}

export function commandCandidates(normalized: string): string[] {
  return normalized.split(/[\n;؛.!؟?]+/).flatMap(part => {
    const followups = part.split(/[,،] *(?:ثم |وبعدها |then )| (?:ثم|وبعدها|and then) +/).slice(1);
    return [commandHead(part), ...followups.map(commandHead)];
  });
}
