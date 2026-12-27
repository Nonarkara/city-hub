/**
 * Who is running this copy. A fork edits this file and nothing else: the embed
 * lines, the link previews, the name sent to OpenStreetMap's free services and
 * the sites the proxy answers all follow it.
 */
export const SITE = {
  /** Where this copy lives. */
  url: 'https://hub.nonarkara.org',
  /** Who visitors write to. */
  contact: 'non@nonarkara.org',
  /** Every other address that serves the same copy. */
  alsoAt: ['https://city-hub.pages.dev', 'https://city.nonarkara.org', 'https://unl-city-hub.pages.dev', 'https://unl.nonarkara.org'],
  /** Cloudflare Pages projects, so their preview addresses may use the proxy. */
  pagesProjects: ['city-hub', 'unl-city-hub'],
}
