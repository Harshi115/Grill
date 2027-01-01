import type { Keyword } from "./types";
import { hasTerm } from "./ats";
import { isKnownSkill, namesOf } from "./skill-names";

const ADVERBS = "(?:(?:also|just|really|actually|recently|previously|once|already|mostly|then|currently|personally)\\s+)*";
// "I used Docker", "I'm certified in AWS", "my degree is from…". Wishes and denials are not facts.
const FIRST_PERSON = new RegExp(`\\b(?:i|we)(?:['’](?:ve|m|re))?\\s+${ADVERBS}(?!(?:want|need|wish|hope|think|feel|guess|plan|like|love|would|could|should|can|may|might|will|must|do|don['’]?t|didn['’]?t|did\\s+not|haven['’]?t|hadn['’]?t|never|not|no|cannot|can['’]?t|wasn['’]?t|am\\s+not|have\\s+(?:to|no|not|never)|ask(?:ed)?|said|meant|see|saw)\\b)\\p{L}+`, "iu");
const MINE = /\bmy\b.{1,60}\b(?:is|was|are|were)\b/i;
const HINDI = /\b(?:maine|mai ne|main ne)\b|\bmujhe\b.+\baat[aie]\b/i;
// "Worked at Demo Ltd as a tester"
const PAST = /^(?:also\s+)?(?!need\b|embed\b|speed\b|feed\b|proceed\b)(?:\p{L}{2,}ed|built|led|wrote|ran|taught|made)\b/iu;
const REQUEST = /^(?:(?:please|pls|also|and|then|now|ok(?:ay)?|can you|could you|just)[\s,]+)*(?:add|include|mention|insert|put|list|write|show)\b/i;

/** The parts of a message that state something the person did or has. "Add Kubernetes experience" is a request, so it returns "". */
export const statedFacts = (message: string): string => message
  .split(/\s*\n\s*|(?<=[.!?;])\s+|,?\s+(?:and|then|so|also)\s+(?=(?:please\s+|also\s+)*(?:add|include|mention|insert|put|list|write|show)\b)|,\s*(?=(?:please\s+|also\s+)*(?:add|include|mention|insert|put|list|write|show)\b)/i)
  .map(s => s.trim()).filter(s => s && !s.endsWith("?") && (FIRST_PERSON.test(s) || MINE.test(s) || HINDI.test(s) || (!REQUEST.test(s) && PAST.test(s)))).join(" ");

const GENERIC = /^(?:a|an|the|my|some|more|any|new|extra|relevant|previous|past|work|working|professional|technical|soft|hard|key|better|strong|other|section|resume|cv|to|in|of|with|for|and|or|about|as|me|experience|skills?|knowledge)$/i;
const SECTION = /^(?:summary|profile|objective|header|contact|languages?|projects?|education|certifications?|achievements?|awards?|interests|hobbies|links?|bullets?|headings?|titles?|numbers?|details?|keywords?|i|i['’].+)$/i;
/** Skills and names the person asks to add without saying they have them, when neither the resume nor their stated facts show them. */
export function unprovenSkills(message: string, known: string, keywords: Keyword[] = []): string[] {
  const request = message.split(/\n|(?<=[.!?;])\s+/).find(s => REQUEST.test(s.trim()));
  if (!request) return [];
  const asked = request.trim().replace(REQUEST, "");
  const named = asked.match(/^\s*(.+?)\s+(?:experience|skills?|knowledge|expertise|certification|certificate)\b/i)?.[1] ?? "";
  const parts = [...named.split(/,|\band\b|&/i).map(p => p.trim().split(/\s+/).filter(w => !GENERIC.test(w)).join(" ")),
    ...keywords.filter(k => hasTerm(asked, k.term)).map(k => k.term),
    ...asked.split(/[\s,;]+/).map(w => w.replace(/^[("'“]+|[)"'”.!?:]+$/g, "")).filter(w => isKnownSkill(w) || (/^\p{Lu}/u.test(w) && !GENERIC.test(w) && !SECTION.test(w)))].filter(Boolean);
  const unique = parts.filter((p, i) => parts.findIndex(q => q.toLowerCase() === p.toLowerCase()) === i);
  return unique.filter(p => !namesOf(p).some(n => hasTerm(known, n)) && !unique.some(q => q !== p && hasTerm(p, q)));
}
