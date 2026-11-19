/** Headlines from an RSS feed (Google News or Bing News search). Pure, so it runs in tests without a browser. */
export interface NewsItem {
  title: string;
  link: string;
  source: string;
  date: string;
}

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
  .trim();

export function readRss(xml: string, max = 8): NewsItem[] {
  const out: NewsItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    const tag = (t: string) => decode(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(m[1])?.[1] ?? '');
    const source = tag('source') || tag('News:Source');
    let title = tag('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const link = tag('link');
    if (!title || !/^https:\/\//.test(link)) continue;
    const d = new Date(tag('pubDate'));
    out.push({ title, link, source, date: Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10) });
    if (out.length >= max) break;
  }
  return out;
}
