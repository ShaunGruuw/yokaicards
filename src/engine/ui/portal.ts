/**
 * True on CrazyGames, which allows no links to other games. The game runs in a frame there, and the frame's
 * own address can be ours (a game submitted as a link), so the pages around it are checked too.
 * Firefox may lack `ancestorOrigins`; there the referrer names the page that holds the frame.
 */
export function onCrazyGames(): boolean {
  const pages = [location.origin, ...Array.from(location.ancestorOrigins ?? [])];
  if (window.parent !== window) pages.push(document.referrer);
  return pages.some((url) => {
    try {
      return new URL(url).hostname.includes('crazygames');
    } catch {
      return false; // no referrer, or a hidden ("null") origin
    }
  });
}
