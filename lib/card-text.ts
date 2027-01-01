import type { Card, Speech } from "./types";

export function speechNotes(s: Speech): string[] {
  const pace = s.seconds >= 5 ? Math.round(s.words / s.seconds * 60) : null;
  const fillers = s.fillers.reduce((n, f) => n + f.count, 0);
  return [
    pace !== null && `Pace: ${pace} words a minute${pace > 170 ? ". Slow down a little." : pace < 100 ? ". A bit slow, so try to speak more fluently." : ", which is comfortable."}`,
    fillers ? `Filler words: ${s.fillers.map(f => `“${f.word}” ${f.count}×`).join(", ")}. Pause silently instead.` : "No filler words noticed.",
    `Length: ${s.seconds} seconds${s.seconds < 20 ? ". Aim for 45 to 90 so you can give an example." : s.seconds > 120 ? ". Try to stay under two minutes." : "."}`
  ].filter((x): x is string => !!x);
}
const list = (title: string, items: string[]) => items.length ? `${title}\n${items.map(i => `• ${i}`).join("\n")}` : "";

/** Plain-text version of a card, for Telegram and for the model's view of the conversation. */
export function cardToText(card: Card): string {
  switch (card.type) {
    case "score": {
      const { report: r } = card;
      return [`Keywords ${r.parts.keywords}%, requirements ${r.parts.requirements}%, structure ${r.parts.structure}%`,
        list("Missing keywords", r.keywords.filter(k => k.status === "missing").map(k => k.term)), list("Fix these first", r.fixes)].filter(Boolean).join("\n\n");
    }
    case "resume": return [card.after !== null && `Match score: ${card.after}`, card.content, card.notes.unchanged ? `No changes were made, and here is why\n${card.notes.unchanged}` : list("What changed", card.notes.diff ?? []), list("Left out", card.notes.omitted)].filter(Boolean).join("\n\n");
    case "question": return `(${card.number} of ${card.total})`;
    case "feedback": return [`Score: ${card.score}/100`, list("What worked", card.strengths), list("What was missing", card.missing), card.speech && list("How you spoke", speechNotes(card.speech))].filter(Boolean).join("\n\n");
    case "interview_report": return [`Overall: ${card.average}/100 (${card.answered} of ${card.total} answered)`, list("Work on these", card.weakest.map(w => `${w.question} (${w.score}/100): ${w.missing.join("; ")}`)), card.speech && list("How you spoke", speechNotes(card.speech))].filter(Boolean).join("\n\n");
    case "draft": return card.segments.map(s => s.text).join(" ");
    case "report": return card.sections.map(s => list(s.heading, s.items)).join("\n\n");
    case "table": return card.rows.map(r => r.map((v, i) => `${card.columns[i]}: ${v}`).join("\n")).join("\n\n");
    case "stories": return card.stories.map(s => `${s.title}\nSituation: ${s.situation}\nTask: ${s.task}\nAction: ${s.action}\nResult: ${s.result}\nUse it for: ${s.fits.join("; ")}`).join("\n\n");
    case "jobs": return [...card.jobs.map(j => `${j.title}, ${j.company} (${j.location})${j.matches.length ? `\nMentions: ${j.matches.join(", ")}` : ""}\n${j.url}`), list("Search more", card.searches.map(s => `${s.site}: ${s.url}`))].filter(Boolean).join("\n\n");
    case "quiz": return [...card.questions.map((q, i) => `${i + 1}. ${q.question}\n${q.options.map((o, j) => `${"ABCD"[j]}) ${o}`).join("\n")}`), `Answers\n${card.questions.map((q, i) => `${i + 1}. ${"ABCD"[q.answer]}: ${q.why}`).join("\n")}`].join("\n\n");
    default: return "";
  }
}
