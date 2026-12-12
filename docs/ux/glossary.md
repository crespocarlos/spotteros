# Glossary

One word per idea, on every screen, in copy and in tests. The pt-BR column is the word the Brazilian Portuguese dictionaries (`frontend/src/i18n/pt-BR/`) use for the same idea, and holds them to one term each.

| Term | pt-BR | Means | Not |
|---|---|---|---|
| Block | bloco | The weeks of workouts the coach makes for you. A new block starts when the last one ends. The stored title is `Workout 7`; the screen says "Block 7". | programme, cycle, plan (as a thing; "Plan" is only the tab) |
| Ask for a new block | pedir um bloco novo | A request, from Plan, that the coach replace the current block; the new one usually arrives within a day and starts that day. A few in 30 days: the sheet says how many (2 in the template). | regenerate, refresh, reset |
| Planned | planejado | The workouts a block asks for. Older blocks estimate it from how often you trained (a screen reader hears "estimated"). Written "9 of 12 workouts". | target, goal |
| Workout | treino | One training day of a block, done in one visit. | session, routine, training day |
| Exercise | exercício | One movement in a workout. | lift, move |
| Set | série | A group of repetitions without a break, confirmed with its numbered circle. Confirmed in order; undoing a set also undoes the sets after it. | round |
| Swipe to complete | deslizar para concluir | Swiping an exercise row confirms every unconfirmed set with the numbers shown. Undo takes them back. | tick |
| Sets × reps | séries × repetições ("reps" on the compact pill) | "4 × 8" is 4 sets of 8; "4 × 6–8" is 4 sets of 6 to 8. Free text after the numbers shows as a note. | "4 / 8" |
| Effort | esforço | How hard a workout felt, 1 (easy) to 5 (max). Shapes the next block. | RPE, difficulty |
| Personal record | recorde pessoal (mark "PR") | A workout where an exercise's estimated one-rep max beat every earlier one. Shown with a star and "PR". | PB, best |
| Estimated one-rep max | carga máxima estimada | Heaviest single rep you could probably lift, from weight × (1 + reps ÷ 30) for sets of 1 to 12 reps. Written "about 82 kg for one rep" (or "about 180.8 lb"). | 1RM, e1RM |
| Weight unit | unidade de peso | Kilograms (kg) or pounds (lb), picked once in Settings; every weight on screen and every weight typed uses it. Sets are stored in kilograms. | units, lbs, kilos |
| Suggested weight | peso sugerido | The weight a weight-and-reps exercise starts at in a workout, from last time's sets: up one step after the top of the rep range on every set, the same otherwise, lighter in a deload week, back up after it. The reps start at what it aims for, and one short line says why. Only a starting point: what you confirm is stored. | target weight, recommended load |
| Hard set | série efetiva | A logged set with at least one rep. The coach counts them per muscle group per week. | working set |
| Deload | descarga (semana de descarga) | The lighter last week of a block, shaded on the weight chart. | recovery week |
| Streak | semanas seguidas | Consecutive weeks (Monday to Sunday) that met the block's weekly target. The week in progress never breaks it. | |
| Bodyweight exercise | peso do corpo | No added load. Logged in reps only; the pill reads "12 reps". | |
| Timed hold | isometria | Held for time (plank). Logged in seconds; the pill reads "45 s". | |
| Rest | descanso | The pause between sets. Starts when a set is confirmed or an exercise completed. | break |
| Complete / done | concluir | An exercise is completed by swiping its row or confirming all its sets. "Done" finishes and saves the workout. | tick |
| Feedback | Feedback | The control that opens Swap, How was it? and Never again for an exercise ([exercise-options.md](exercise-options.md)). | Options, menu, more |
| Swap | trocar / troca | Replace an exercise with a stored alternative for the rest of the block. Not an exclusion. | substitute, replace |
| Never again / excluded | Nunca mais / excluído | Left out of every next block. A Hurts rating does the same. Settings lists them with Restore. | banned, blocked, hidden |
| How to | Como fazer | The labelled button on each row that opens its guidance. | ? |
| Draft guidance | (the draft line of the how-to) | The badge shown until a person has reviewed an exercise's guidance. | beta, AI |
| Health question | pergunta de saúde | The yes/no question on the terms screen; a "yes" asks to check with a doctor first and never blocks. | PAR-Q, screening, medical check |
| Privacy notice | aviso de privacidade | The page at `#/privacy` and the line accepted before onboarding. | privacy policy, terms and conditions |
| Invite code | código de convite | The one-use code typed on "Have an invite code?". | token, key, voucher |
| Export my data / Delete my account | Exportar meus dados / Excluir minha conta | The Settings rows that download or erase everything stored about the person. | deactivate |
| Import workouts | Importar treinos | The Settings row that adds past workouts from another app's CSV export. | sync, upload |
| Search YouTube | Pesquisar no YouTube | The button when no checked video exists. It says it is a search. | Watch video |
| (the coach) | coach | What builds the blocks; pt-BR keeps the loanword, as Brazilian gyms do. A person who reviews guidance is "um profissional". | treinador (for the app) |

## Rules

- No vendor or service name on screen. The exception is the privacy notice (`i18n/<language>/account.ts`), which names the services that handle data.
- Time in plain words: "today", "yesterday", "3 days ago" (`relativeDay`), never "14d ago". In pt-BR: "hoje", "ontem", "há 3 dias".
- pt-BR addresses the person as "você", never "tu". A count that can be 0 takes the plural word ("0 treinos"): pt-BR's plural rules give 0 the singular form, so the dictionaries handle it.
- Support text is at least 12 px; buttons and rows at least 44 px.
