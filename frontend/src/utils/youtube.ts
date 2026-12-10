// Every YouTube link the app draws is built or checked here. Only `https` links to YouTube's own
// hosts are accepted; anything else (http, another host, a `javascript:` URL, a look-alike such as
// `youtube.com.evil.example`) is refused, so a bad value in a block or in the guidance table never
// becomes a link. Nothing here opens a window: the sheet uses a plain link with `target="_blank"`.

const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/** The privacy-enhanced embed host: no YouTube cookies until the video is played. */
const EMBED_HOST = 'https://www.youtube-nocookie.com'

/** The URL when it is an `https` link to a YouTube host, else null. */
export const youtubeUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  if (url.port && url.port !== '443') return null
  return HOSTS.includes(url.hostname.toLowerCase()) ? url.href : null
}

const start = (s: number | undefined): string =>
  s !== undefined && Number.isInteger(s) && s > 0 ? `&start=${s}` : ''

/** The watch page of a video id (opened in a new tab), or null for an id that is not 11 characters of the YouTube alphabet. */
export const watchUrl = (id: string, startSeconds?: number): string | null =>
  VIDEO_ID.test(id) ? `https://www.youtube.com/watch?v=${id}${start(startSeconds)}` : null

/** The iframe source of a video id, on the no-cookie host, with related videos limited to the same channel. */
export const embedUrl = (id: string, startSeconds?: number): string | null =>
  VIDEO_ID.test(id) ? `${EMBED_HOST}/embed/${id}?rel=0${start(startSeconds)}` : null

/** What the search opens: the exercise name and its main equipment, so the results match the machine. */
export const searchQuery = (name: string, equipment?: string): string => {
  const first = equipment?.split(' + ')[0]?.trim()
  // The floor is not a machine to search for.
  return first && !/floor|mat\b/i.test(first) ? `${name} ${first}` : name
}

/** The YouTube search results page for a query (a search, not a video). */
export const searchUrl = (query: string): string =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
