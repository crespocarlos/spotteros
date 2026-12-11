// The "How to" sheet (`GuidanceSheet`, a lazy chunk a workout needs offline). The guidance itself (summary,
// steps, cues, muscles, equipment) is the coach's data and is not translated here.

export const draft =
  'Written by the app, not yet checked by a coach. Stop and ask someone in the gym if you are unsure.'
export const loading = 'Loading how to…'
/** One line about why the full text is missing, above the cues that stand in for it. */
export const unavailable = {
  offline: 'The full how-to needs a connection the first time. Showing the cues for now.',
  missing: 'The full how-to is not available yet for this exercise. Showing its cues.',
}
export const feedback = 'Feedback'
export const close = 'Close'
export const sectionsVideo = 'Video'
export const sectionsEquipment = 'Equipment'
export const sectionsCues = 'Cues'
export const sectionsMuscles = 'Muscles worked'
export const sectionsAlternatives = 'Alternatives'
export const sectionsFindIt = 'Where to find it'
export const sectionsSetUp = 'Set up'
export const sectionsSteps = 'Steps'
export const sectionsMistakes = 'Common mistakes'
export const sectionsBreathing = 'Breathing'
export const sectionsSafety = 'Safety'
/** Between the primary and the secondary muscles. */
export const musclesThen = ', then '
export const alternativesHelp = 'These train similar muscles in a different way.'
export const checkGym = 'Check this against your gym'
/** "Equipment: Cable machine". */
export const equipmentLine = (machine: string) => `Equipment: ${machine}`
/** The player's title: "Squat: How to squat". */
export const videoTitle = (name: string, video: string) => `${name}: ${video}`
export const videoPrivacy = 'Playing loads YouTube, which may set cookies and see your IP address.'
export const videoPlay = 'Play video'
export const videoOpen = 'Open on YouTube'
export const videoOpenUnchecked = 'Open on YouTube (not checked)'
export const videoSearch = 'Search YouTube'
export const videoSearchNote = (query: string) =>
  `This is a search for “${query}”, not a checked video.`
