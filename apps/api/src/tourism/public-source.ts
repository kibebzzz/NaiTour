const officialOperatorHosts = new Set([
  "kws.go.ke",
  "museums.or.ke",
  "nairobiarboretum.org",
  "friendsofkarura.org",
  "giraffecentre.org",
  "sheldrickwildlifetrust.org",
]);

/** Returns a public visitor-information URL only for known official operators. */
export function getOfficialVisitorInformationUrl(sourceUrl: string): string | null {
  try {
    const url = new URL(sourceUrl);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !officialOperatorHosts.has(hostname)
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
